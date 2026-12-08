'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArquivoIcone } from '@/components/ArquivoIcone';
import { ModalCompartilhar } from '@/components/ModalCompartilhar';
import { ModalMover } from '@/components/ModalMover';
import { ModalEditorTexto } from '@/components/ModalEditorTexto';
import { EVENTO_DOCUMENTOS_MUDARAM, useEdicaoGoogle } from '@/components/EdicaoGoogle';
import { ehTextoEditavel, TAMANHO_MAXIMO_TEXTO } from '@/lib/texto';
import { PopoverAparencia } from '@/components/PopoverAparencia';
import { PainelArquivo, type AcoesDeEdicao, type Selecao } from '@/components/PainelArquivo';
import { PermissoesDocumentos } from '@/components/PermissoesDocumentos';
import { useDialogo } from '@/components/Dialogo';
import {
  IconeBaixo, IconeBusca, IconeDireita, IconeEnviar, IconeEquipe, IconeGrade, IconeLista,
  IconeMais, IconeMaisTres, IconePaleta, IconePasta, IconeRelogio,
} from '@/components/icones';
import {
  dataDocumento, MAXIMO_POR_ENVIO, tamanhoDocumento, TAMANHO_MAXIMO_DOCUMENTO,
  TAMANHO_MAXIMO_DOCUMENTO_TEXTO, tipoVisual, validarNomePasta, type CompartilhadoComigo,
  type DocumentoUI, type ModoDocumentos, type PastaUI,
} from '@/lib/documentos';
import type { Notificar } from '@/lib/tipos';
import {
  ehLixoDeSistema, lerArrastados, lerSelecao, type Envio, type ItemEnvio,
} from '@/lib/envio-pastas';
import {
  acharPeloNome, ehAtalhoDoGoogle, entrarNoGoogle, escolherNoDrive, googleConfigurado, idDoAtalho,
  idsEmLinks,
  montarEnvio, seletorConfigurado,
} from '@/lib/google-drive';
import { LogoDrive } from '@/components/LogoDrive';
import { guardar, lerGuardado } from '@/lib/guardado-local';

/** Onde a árvore de pastas fica guardada no navegador (ver /api/documentos/pastas). */
const CHAVE_ARVORE = 'documentos:arvore';

type DadosArvore = {
  modo: ModoDocumentos;
  pastas: PastaUI[];
  avulsos: DocumentoUI[];
  armazenamento: { bytes: number; arquivos: number } | null;
  compartilhadosComigo: number;
  podeEditarAlgo: boolean;
};
type ArvoreGuardada = { usuario: string; etag: string | null; marca: unknown; dados: DadosArvore };
type Mudancas = {
  /** No modo compartilhado vêm com editavel/raiz/passagem; no completo, não (são sempre os mesmos). */
  pastas: (Omit<PastaUI, 'arquivos' | 'compartilhadaCom' | 'editavel' | 'raiz' | 'passagem'>
    & Partial<Pick<PastaUI, 'editavel' | 'raiz' | 'passagem'>>)[];
  ids: string[] | null;
  contagens: [string, number][] | null;
  compartilhadas: [string, number][] | null;
  avulsos?: DocumentoUI[];
  armazenamento?: { bytes: number; arquivos: number };
  compartilhadosComigo: number;
};

const paraBase64Url = (t: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(t))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Aplica sobre a cópia guardada só o que mudou (modo completo). */
/**
 * Junta as mudanças à cópia guardada. Null quando a cópia não serve mais:
 * apareceu uma pasta antiga que ela não tinha (no modo compartilhado, uma
 * pasta trazida de fora para dentro do que foi liberado — as subpastas dela
 * também faltam), e então a árvore vem inteira.
 */
function aplicarMudancas(antes: DadosArvore, desdeT: string, m: Mudancas): DadosArvore | null {
  const porId = new Map(antes.pastas.map((p) => [p.id, p]));
  if (m.pastas.some((p) => !porId.has(p.id) && p.criadoEm < desdeT)) return null;
  if (m.ids) {
    const existem = new Set(m.ids);
    for (const id of [...porId.keys()]) if (!existem.has(id)) porId.delete(id);
  }
  for (const p of m.pastas) {
    const velha = porId.get(p.id);
    porId.set(p.id, {
      ...p,
      arquivos: velha?.arquivos ?? 0,
      compartilhadaCom: velha?.compartilhadaCom ?? 0,
      editavel: p.editavel ?? true,
      raiz: p.raiz ?? false,
      passagem: p.passagem ?? false,
    });
  }
  let pastas = [...porId.values()];
  if (m.contagens) {
    const n = new Map(m.contagens);
    pastas = pastas.map((p) => ({ ...p, arquivos: n.get(p.id) ?? 0 }));
  }
  if (m.compartilhadas) {
    const n = new Map(m.compartilhadas);
    pastas = pastas.map((p) => ({ ...p, compartilhadaCom: n.get(p.id) ?? 0 }));
  }
  pastas.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
  return {
    ...antes,
    pastas,
    avulsos: m.avulsos ?? antes.avulsos,
    armazenamento: m.armazenamento ?? antes.armazenamento,
    compartilhadosComigo: m.compartilhadosComigo,
  };
}

type Aba = 'pastas' | 'recentes' | 'compartilhados' | 'permissoes';

/** O que a pessoa pode fazer em cada pasta ou arquivo. Ver `pode` na tela. */
type Pode = {
  criarEm: (pastaId: string | null) => boolean;
  alterarPasta: (p: PastaUI) => boolean;
  alterarDocumento: (d: DocumentoUI) => boolean;
};

/** Quantos arquivos sobem ao R2 em paralelo. */
const ENVIOS_SIMULTANEOS = 3;

/**
 * Área de documentos: as pastas da MSA guardadas no Radar (R2), no lugar do
 * Google Drive. A árvore vem inteira numa chamada; os arquivos, por pasta.
 *
 * Dois modos, decididos pelo servidor:
 * - completo: quem tem a área liberada cria, renomeia, personaliza, duplica,
 *   compartilha e exclui qualquer pasta ou arquivo;
 * - compartilhado: quem só recebeu itens compartilhados vê e baixa esses
 *   itens, sem alterar nada.
 */
export function TelaArquivos({ notificar, sessaoId }: { notificar: Notificar; sessaoId?: string }) {
  const { confirmar, pedirTexto } = useDialogo();

  const [modo, setModo] = useState<ModoDocumentos | null>(null);
  const [pastas, setPastas] = useState<PastaUI[] | null>(null);
  const [avulsos, setAvulsos] = useState<DocumentoUI[]>([]);
  const [armazenamento, setArmazenamento] = useState<{ bytes: number; arquivos: number } | null>(null);
  const [pastaAtual, setPastaAtual] = useState<string | null>(null);
  const [documentos, setDocumentos] = useState<DocumentoUI[]>([]);
  const [carregandoDocs, setCarregandoDocs] = useState(false);
  const [aba, setAba] = useState<Aba>('pastas');
  const [selecao, setSelecao] = useState<Selecao | null>(null);
  const [busca, setBusca] = useState('');
  const [resultados, setResultados] = useState<DocumentoUI[] | null>(null);
  const [emGrade, setEmGrade] = useState(false);
  const [abertas, setAbertas] = useState<Set<string>>(new Set());
  const [envio, setEnvio] = useState<{ feitos: number; total: number } | null>(null);
  /** Lendo as pastas escolhidas no Google Drive: quantos arquivos já achou. */
  const [lendoDrive, setLendoDrive] = useState<number | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const [compartilhando, setCompartilhando] = useState<Selecao | null>(null);
  /** Quantos itens foram compartilhados com a pessoa; zero esconde a aba. */
  const [qtdComigo, setQtdComigo] = useState(0);
  /** Colaborador com alguma pasta liberada para editar (gestores: sempre). */
  const [podeEditarAlgo, setPodeEditarAlgo] = useState(false);
  const [comigo, setComigo] = useState<CompartilhadoComigo[] | null>(null);
  const [movendo, setMovendo] = useState<Selecao | null>(null);
  /** Arquivo de texto aberto no editor do Radar. */
  const [editando, setEditando] = useState<DocumentoUI | null>(null);
  /** Balão rápido de cor e emoji: qual pasta e onde ele abre na tela. */
  const [aparencia, setAparencia] = useState<{ pastaId: string; x: number; y: number } | null>(null);
  /** O que está sendo arrastado dentro da tela (não confundir com arquivos do computador). */
  const arrastado = useRef<Selecao | null>(null);
  /** Pasta sob o cursor durante o arraste, para destacá-la. Null = raiz. */
  const [alvoArraste, setAlvoArraste] = useState<string | null | undefined>(undefined);
  const entradaArquivo = useRef<HTMLInputElement>(null);
  const entradaPasta = useRef<HTMLInputElement>(null);
  /* "Enviar pasta": o atributo não existe nos tipos do React, então vai pelo DOM. */
  useEffect(() => {
    entradaPasta.current?.setAttribute('webkitdirectory', '');
    entradaPasta.current?.setAttribute('directory', '');
  }, [modo]);

  const completo = modo === 'completo';

  /* ── Carregamento ─────────────────────────────────────────────────────── */

  const carregarPastas = useCallback(async (inteira = false) => {
    /*
     * A árvore inteira chega a ~3 MB saindo do banco (nos dois modos). Fica
     * guardada no navegador: manda-se a marca da cópia e volta só o que mudou.
     */
    const guardada = inteira ? null : await lerGuardado<ArvoreGuardada>(CHAVE_ARVORE);
    const minha = guardada && guardada.usuario === (sessaoId ?? '') && guardada.marca ? guardada : null;
    const desde = minha ? `?desde=${paraBase64Url(JSON.stringify(minha.marca))}` : '';
    const res = await fetch(`/api/documentos/pastas${desde}`, { cache: 'no-store' }).catch(() => null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const resposta: any = res ? await res.json().catch(() => null) : null;
    if (!res?.ok || !resposta) {
      notificar(resposta?.erro ?? 'Não foi possível carregar as pastas.', 'erro');
      setPastas((p) => p ?? []);
      return;
    }
    let dados: DadosArvore = resposta;
    if (resposta.tipo === 'igual' && minha) {
      dados = { ...minha.dados, compartilhadosComigo: resposta.compartilhadosComigo };
    } else if (resposta.tipo === 'mudancas' && minha) {
      const juntas = aplicarMudancas(minha.dados, (minha.marca as { t?: string }).t ?? '', resposta);
      if (!juntas) { await carregarPastas(true); return; }
      dados = juntas;
    } else if (resposta.tipo !== 'inteira') {
      // Diferença sem cópia para aplicar (não deveria acontecer): pede a árvore inteira.
      if (!inteira) await carregarPastas(true);
      return;
    }
    void guardar(CHAVE_ARVORE, {
      usuario: sessaoId ?? '',
      etag: null,
      marca: resposta.marca ?? null,
      dados,
    } satisfies ArvoreGuardada);
    setModo(dados.modo);
    setPastas(dados.pastas);
    setAvulsos(dados.avulsos ?? []);
    setArmazenamento(dados.armazenamento);
    setQtdComigo(dados.compartilhadosComigo ?? 0);
    setPodeEditarAlgo(Boolean(dados.podeEditarAlgo));
  }, [notificar, sessaoId]);

  const carregarDocumentos = useCallback(async () => {
    if (aba === 'compartilhados') { setDocumentos([]); return; }
    const url = aba === 'recentes'
      ? '/api/documentos?recentes=1'
      : pastaAtual ? `/api/documentos?pastaId=${encodeURIComponent(pastaAtual)}` : null;
    if (!url) { setDocumentos([]); return; }
    setCarregandoDocs(true);
    const res = await fetch(url);
    const dados = await res.json().catch(() => null);
    setCarregandoDocs(false);
    if (!res.ok || !Array.isArray(dados)) {
      notificar(dados?.erro ?? 'Não foi possível carregar os arquivos.', 'erro');
      return;
    }
    setDocumentos(dados);
  }, [aba, pastaAtual, notificar]);

  useEffect(() => { void carregarPastas(); }, [carregarPastas]);
  useEffect(() => { void carregarDocumentos(); }, [carregarDocumentos]);

  /* Uma edição no Google foi trazida para o Radar: atualiza tamanho e data na lista. */
  useEffect(() => {
    const recarregar = () => { void carregarDocumentos(); };
    window.addEventListener(EVENTO_DOCUMENTOS_MUDARAM, recarregar);
    return () => window.removeEventListener(EVENTO_DOCUMENTOS_MUDARAM, recarregar);
  }, [carregarDocumentos]);

  /*
   * A lista "Compartilhados comigo" aparece na aba própria e, para quem só
   * recebeu compartilhamentos, também é o início da área.
   */
  const mostrarComigo =
    aba === 'compartilhados' || (modo === 'compartilhado' && aba === 'pastas' && pastaAtual === null);
  useEffect(() => {
    if (!mostrarComigo) return;
    let vivo = true;
    (async () => {
      const res = await fetch('/api/documentos/compartilhados-comigo');
      const dados = await res.json().catch(() => null);
      if (!vivo) return;
      if (!res.ok || !Array.isArray(dados)) {
        notificar(dados?.erro ?? 'Não foi possível carregar os compartilhados.', 'erro');
        setComigo([]);
        return;
      }
      setComigo(dados);
    })();
    return () => { vivo = false; };
  }, [mostrarComigo, notificar]);

  /* Busca no servidor, com uma pausa para não consultar a cada tecla. */
  useEffect(() => {
    const termo = busca.trim();
    if (termo.length < 2) { setResultados(null); return; }
    const t = setTimeout(async () => {
      const res = await fetch(`/api/documentos?busca=${encodeURIComponent(termo)}`);
      const dados = await res.json().catch(() => null);
      if (res.ok && Array.isArray(dados)) setResultados(dados);
    }, 300);
    return () => clearTimeout(t);
  }, [busca]);

  /* ── Índices da árvore ────────────────────────────────────────────────── */
  /* São milhares de pastas: procurar filhas varrendo a lista a cada nó
   * travaria a tela. Os índices são montados uma vez por carga. */

  const porId = useMemo(() => new Map((pastas ?? []).map((p) => [p.id, p])), [pastas]);

  const filhasPorPai = useMemo(() => {
    const mapa = new Map<string | null, PastaUI[]>();
    for (const p of pastas ?? []) {
      const lista = mapa.get(p.paiId);
      if (lista) lista.push(p); else mapa.set(p.paiId, [p]);
    }
    return mapa;
  }, [pastas]);

  const filhasDe = useCallback(
    (paiId: string | null) => filhasPorPai.get(paiId) ?? [],
    [filhasPorPai],
  );

  const caminhoDe = useCallback((id: string | null): PastaUI[] => {
    const caminho: PastaUI[] = [];
    let atual = id ? porId.get(id) : undefined;
    while (atual) {
      caminho.unshift(atual);
      atual = atual.paiId ? porId.get(atual.paiId) : undefined;
    }
    return caminho;
  }, [porId]);

  /** Subpastas e arquivos em todos os níveis abaixo de uma pasta. */
  const totaisDe = useCallback((id: string) => {
    let subpastas = 0;
    let arquivos = porId.get(id)?.arquivos ?? 0;
    const fila = [id];
    while (fila.length) {
      for (const f of filhasDe(fila.pop()!)) {
        subpastas++;
        arquivos += f.arquivos;
        fila.push(f.id);
      }
    }
    return { subpastas, arquivos };
  }, [porId, filhasDe]);

  /*
   * Permissões, espelhando o servidor (que é quem decide): gestores podem
   * tudo; colaboradores criam e alteram só dentro das pastas liberadas com
   * "editar", e não alteram a pasta liberada em si.
   */
  const pode: Pode = useMemo(() => ({
    criarEm: (id) => completo || (id !== null && Boolean(porId.get(id)?.editavel)),
    alterarPasta: (p) => completo || (p.editavel && !p.raiz),
    alterarDocumento: (d) => completo || Boolean(porId.get(d.pastaId)?.editavel),
  }), [completo, porId]);

  /** A pasta e todas as que estão abaixo dela — destinos proibidos ao movê-la. */
  const subarvoreDe = useCallback((id: string) => {
    const ids = new Set([id]);
    const fila = [id];
    while (fila.length) {
      for (const f of filhasDe(fila.pop()!)) { ids.add(f.id); fila.push(f.id); }
    }
    return ids;
  }, [filhasDe]);

  /* A primeira pasta de cima já começa aberta na árvore. */
  useEffect(() => {
    if (!pastas) return;
    setAbertas((a) => (a.size > 0 ? a : new Set(filhasDe(null).map((p) => p.id))));
  }, [pastas, filhasDe]);

  /* Se a pasta aberta sumiu (excluída), volta para o início. */
  useEffect(() => {
    if (pastas && pastaAtual && !porId.has(pastaAtual)) setPastaAtual(null);
  }, [pastas, pastaAtual, porId]);

  const subpastas = aba === 'pastas' ? filhasDe(pastaAtual) : [];
  const caminho = caminhoDe(pastaAtual);
  const buscando = resultados !== null;

  function abrirPasta(id: string | null) {
    setAba('pastas');
    setPastaAtual(id);
    setSelecao(null);
    setBusca('');
    if (id) {
      // Abre na árvore o caminho até ela, para a pessoa ver onde está.
      setAbertas((a) => {
        const nova = new Set(a);
        for (const p of caminhoDe(id)) nova.add(p.id);
        return nova;
      });
    }
  }

  /** Atualiza uma pasta na lista local sem recarregar a árvore inteira. */
  function trocarPasta(id: string, mudanca: Partial<PastaUI>) {
    setPastas((l) => l && l.map((p) => (p.id === id ? { ...p, ...mudanca } : p)));
    setSelecao((s) => (s?.tipo === 'pasta' && s.pasta.id === id
      ? { tipo: 'pasta', pasta: { ...s.pasta, ...mudanca } } : s));
  }

  function trocarDocumento(doc: DocumentoUI) {
    setDocumentos((l) => l.map((d) => (d.id === doc.id ? doc : d)));
    setResultados((l) => l && l.map((d) => (d.id === doc.id ? doc : d)));
    setSelecao((s) => (s?.tipo === 'documento' && s.documento.id === doc.id
      ? { tipo: 'documento', documento: doc } : s));
  }

  /** Duplo clique: texto abre no editor do Radar; o resto, numa aba nova. */
  function abrirArquivo(d: DocumentoUI) {
    if (ehTextoEditavel(d.nome) && d.tamanho <= TAMANHO_MAXIMO_TEXTO) setEditando(d);
    else window.open(`/api/documentos/${d.id}`, '_blank', 'noopener');
  }

  /* ── Ações (só no modo completo) ──────────────────────────────────────── */

  async function novaPasta(paiId: string | null = pastaAtual) {
    const onde = paiId ? porId.get(paiId)?.nome : null;
    const nome = await pedirTexto({
      titulo: 'Nova pasta',
      mensagem: onde ? `Dentro de "${onde}".` : 'No primeiro nível.',
      rotulo: 'Nome da pasta',
      confirmar: 'Criar',
      validar: validarNomePasta,
    });
    if (nome === null) return;
    const res = await fetch('/api/documentos/pastas', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nome, paiId }),
    });
    const dados = await res.json().catch(() => null);
    if (!res.ok) { notificar(dados?.erro ?? 'Não foi possível criar a pasta.', 'erro'); return; }
    notificar(`Pasta "${nome.trim()}" criada.`, 'ok');
    if (paiId) setAbertas((a) => new Set(a).add(paiId));
    await carregarPastas();
  }

  async function renomearPasta(pasta: PastaUI) {
    const nome = await pedirTexto({
      titulo: 'Renomear pasta',
      rotulo: 'Nome da pasta',
      valorInicial: pasta.nome,
      confirmar: 'Salvar',
      validar: validarNomePasta,
    });
    if (nome === null || nome.trim() === pasta.nome) return;
    const res = await fetch(`/api/documentos/pastas/${pasta.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nome }),
    });
    const dados = await res.json().catch(() => null);
    if (!res.ok) { notificar(dados?.erro ?? 'Não foi possível renomear.', 'erro'); return; }
    notificar('Pasta renomeada.', 'ok');
    trocarPasta(pasta.id, { nome: nome.trim() });
  }

  async function personalizar(pasta: PastaUI, mudanca: { cor?: string | null; emoji?: string | null }) {
    const antes = { cor: pasta.cor, emoji: pasta.emoji };
    // Muda na hora; se o servidor recusar, volta como estava.
    trocarPasta(pasta.id, {
      ...('cor' in mudanca ? { cor: mudanca.cor === 'azul' ? null : mudanca.cor ?? null } : {}),
      ...('emoji' in mudanca ? { emoji: mudanca.emoji ?? null } : {}),
    });
    const res = await fetch(`/api/documentos/pastas/${pasta.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(mudanca),
    });
    if (!res.ok) {
      const dados = await res.json().catch(() => null);
      trocarPasta(pasta.id, antes);
      notificar(dados?.erro ?? 'Não foi possível personalizar a pasta.', 'erro');
    }
  }

  async function duplicarPasta(pasta: PastaUI) {
    const { subpastas: n, arquivos } = totaisDe(pasta.id);
    const segue = await confirmar({
      titulo: `Duplicar "${pasta.nome}"?`,
      mensagem: 'A cópia fica ao lado da original, com tudo o que há dentro. Os arquivos não ocupam espaço extra.',
      detalhes: n + arquivos > 0
        ? [`Serão copiados: ${n} ${n === 1 ? 'subpasta' : 'subpastas'} e ${arquivos} ${arquivos === 1 ? 'arquivo' : 'arquivos'}.`]
        : undefined,
      confirmar: 'Duplicar',
      tom: 'neutro',
    });
    if (!segue) return;
    const res = await fetch(`/api/documentos/pastas/${pasta.id}/duplicar`, { method: 'POST' });
    const dados = await res.json().catch(() => null);
    if (!res.ok) { notificar(dados?.erro ?? 'Não foi possível duplicar.', 'erro'); return; }
    notificar(`Pasta duplicada como "${dados.nome}".`, 'ok');
    await carregarPastas();
  }

  async function excluirPasta(pasta: PastaUI) {
    const { subpastas: n, arquivos } = totaisDe(pasta.id);
    const detalhes = [];
    if (n > 0) detalhes.push(`${n} ${n === 1 ? 'subpasta' : 'subpastas'}`);
    if (arquivos > 0) detalhes.push(`${arquivos} ${arquivos === 1 ? 'arquivo' : 'arquivos'}`);
    const segue = await confirmar({
      titulo: `Excluir "${pasta.nome}"?`,
      mensagem: detalhes.length
        ? 'Tudo o que está dentro dela será apagado junto, sem lixeira para recuperar.'
        : 'A pasta está vazia.',
      detalhes: detalhes.length ? [`Serão apagados: ${detalhes.join(' e ')}.`] : undefined,
      confirmar: 'Excluir',
      tom: 'perigo',
    });
    if (!segue) return;
    const res = await fetch(`/api/documentos/pastas/${pasta.id}`, { method: 'DELETE' });
    const dados = await res.json().catch(() => null);
    if (!res.ok) { notificar(dados?.erro ?? 'Não foi possível excluir.', 'erro'); return; }
    notificar(`Pasta "${pasta.nome}" excluída.`, 'ok');
    setSelecao(null);
    if (pastaAtual && caminhoDe(pastaAtual).some((p) => p.id === pasta.id)) {
      setPastaAtual(pasta.paiId);
    }
    await carregarPastas();
  }

  async function renomearDocumento(doc: DocumentoUI) {
    const nome = await pedirTexto({
      titulo: 'Renomear arquivo',
      rotulo: 'Nome do arquivo',
      valorInicial: doc.nome,
      confirmar: 'Salvar',
      validar: (v) => (v.trim() ? null : 'Dê um nome ao arquivo.'),
    });
    if (nome === null || nome.trim() === doc.nome) return;
    const res = await fetch(`/api/documentos/${doc.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nome }),
    });
    const dados = await res.json().catch(() => null);
    if (!res.ok) { notificar(dados?.erro ?? 'Não foi possível renomear.', 'erro'); return; }
    trocarDocumento({ ...doc, nome: dados.nome as string });
    notificar('Arquivo renomeado.', 'ok');
  }

  async function duplicarDocumento(doc: DocumentoUI) {
    const res = await fetch(`/api/documentos/${doc.id}/duplicar`, { method: 'POST' });
    const dados = await res.json().catch(() => null);
    if (!res.ok) { notificar(dados?.erro ?? 'Não foi possível duplicar.', 'erro'); return; }
    notificar(`Arquivo duplicado como "${dados.nome}".`, 'ok');
    setSelecao({ tipo: 'documento', documento: dados });
    await Promise.all([carregarPastas(), carregarDocumentos()]);
  }

  async function excluirDocumento(doc: DocumentoUI) {
    const segue = await confirmar({
      titulo: `Excluir "${doc.nome}"?`,
      mensagem: 'O arquivo é apagado do armazenamento, sem lixeira para recuperar.',
      confirmar: 'Excluir',
      tom: 'perigo',
    });
    if (!segue) return;
    const res = await fetch(`/api/documentos/${doc.id}`, { method: 'DELETE' });
    const dados = await res.json().catch(() => null);
    if (!res.ok) { notificar(dados?.erro ?? 'Não foi possível excluir.', 'erro'); return; }
    setDocumentos((l) => l.filter((d) => d.id !== doc.id));
    setResultados((l) => l && l.filter((d) => d.id !== doc.id));
    setSelecao(null);
    notificar('Arquivo excluído.', 'ok');
    await carregarPastas();
  }

  /** Onde o item está hoje: o pai da pasta ou a pasta do arquivo. */
  function origemDe(s: Selecao): string | null {
    return s.tipo === 'pasta' ? s.pasta.paiId : s.documento.pastaId;
  }

  /**
   * Leva a pasta ou o arquivo para outra pasta (null = primeiro nível, só
   * para pastas). As regras de verdade são do servidor; aqui só se evita
   * chamá-lo para o que certamente seria recusado.
   */
  async function moverItem(s: Selecao, destinoId: string | null): Promise<boolean> {
    const nome = s.tipo === 'pasta' ? s.pasta.nome : s.documento.nome;
    const destinoNome = destinoId ? porId.get(destinoId)?.nome ?? 'a pasta' : 'o primeiro nível';
    if (origemDe(s) === destinoId) return false;
    if (s.tipo === 'documento' && destinoId === null) {
      notificar('Arquivos precisam ficar dentro de uma pasta.', 'info');
      return false;
    }
    if (s.tipo === 'pasta' && destinoId && subarvoreDe(s.pasta.id).has(destinoId)) {
      notificar('Uma pasta não pode ir para dentro dela mesma.', 'erro');
      return false;
    }

    const res = await fetch(
      s.tipo === 'pasta' ? `/api/documentos/pastas/${s.pasta.id}` : `/api/documentos/${s.documento.id}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(s.tipo === 'pasta' ? { paiId: destinoId } : { pastaId: destinoId }),
      },
    );
    const dados = await res.json().catch(() => null);
    if (!res.ok) {
      notificar(dados?.erro ?? 'Não foi possível mover.', 'erro');
      return false;
    }

    notificar(`"${nome}" movido para ${destinoId ? `"${destinoNome}"` : destinoNome}.`, 'ok');
    if (s.tipo === 'pasta') {
      trocarPasta(s.pasta.id, { paiId: destinoId });
    } else {
      const movido = { ...s.documento, pastaId: destinoId! };
      setResultados((l) => l && l.map((d) => (d.id === movido.id ? movido : d)));
      setSelecao((sel) => (sel?.tipo === 'documento' && sel.documento.id === movido.id
        ? { tipo: 'documento', documento: movido } : sel));
    }
    if (destinoId) {
      setAbertas((a) => {
        const nova = new Set(a);
        for (const p of caminhoDe(destinoId)) nova.add(p.id);
        return nova;
      });
    }
    await Promise.all([carregarPastas(), carregarDocumentos()]);
    return true;
  }

  /* ── Arrastar e soltar dentro da tela ─────────────────────────────────── */

  function comecarArraste(e: React.DragEvent, s: Selecao) {
    arrastado.current = s;
    e.dataTransfer.effectAllowed = 'move';
    // Algum dado é obrigatório para o Firefox iniciar o arraste.
    e.dataTransfer.setData('text/plain', s.tipo === 'pasta' ? s.pasta.nome : s.documento.nome);
  }

  function terminarArraste() {
    arrastado.current = null;
    setAlvoArraste(undefined);
  }

  /** Props de uma pasta (ou da raiz, com null) que aceita itens soltos sobre ela. */
  function soltavel(destinoId: string | null) {
    if (!pode.criarEm(destinoId)) return {};
    return {
      onDragOver: (e: React.DragEvent) => {
        const s = arrastado.current;
        if (!s) return;
        if (s.tipo === 'documento' && destinoId === null) return;
        if (s.tipo === 'pasta' && destinoId && subarvoreDe(s.pasta.id).has(destinoId)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        if (alvoArraste !== destinoId) setAlvoArraste(destinoId);
      },
      onDragLeave: () => setAlvoArraste(undefined),
      onDrop: async (e: React.DragEvent) => {
        const s = arrastado.current;
        if (!s) return;
        e.preventDefault();
        e.stopPropagation();
        terminarArraste();
        if (origemDe(s) === destinoId) return;
        // Pasta leva tudo o que tem dentro: um soltar acidental faria estrago.
        if (s.tipo === 'pasta') {
          const destinoNome = destinoId ? porId.get(destinoId)?.nome : 'o primeiro nível';
          const segue = await confirmar({
            titulo: `Mover "${s.pasta.nome}"?`,
            mensagem: `A pasta vai, com tudo o que há dentro, para ${destinoId ? `"${destinoNome}"` : destinoNome}.`,
            confirmar: 'Mover',
            tom: 'neutro',
          });
          if (!segue) return;
        }
        await moverItem(s, destinoId);
      },
    };
  }

  /**
   * Envia arquivos — soltos, pastas inteiras ou vindos do Google Drive — para
   * a pasta aberta.
   *
   * Pastas são recriadas com a mesma estrutura (as que já existem com o mesmo
   * nome são aproveitadas). Um item problemático não derruba o resto: ele é
   * pulado e aparece no aviso final. Arquivos de 0 bytes são aceitos. Atalhos
   * .gdoc/.gsheet do Google Drive para computador viram o documento de verdade,
   * baixado do Google.
   */
  async function enviar(entrada: Envio, problemasAntes: string[] = []) {
    if (!pastaAtual) {
      notificar('Abra uma pasta para enviar arquivos para ela.', 'info');
      return;
    }
    const destino = pastaAtual;
    const problemas = [...problemasAntes];
    let itens = entrada.itens.filter((i) => {
      if (ehLixoDeSistema(i.nome)) return false;
      if (i.tamanho !== null && i.tamanho > TAMANHO_MAXIMO_DOCUMENTO) {
        problemas.push(`"${i.nome}" passa de ${TAMANHO_MAXIMO_DOCUMENTO_TEXTO}`);
        return false;
      }
      return true;
    });

    // Atalhos do Google Drive para computador: não têm o conteúdo, só apontam
    // para o documento online. Troca cada um pelo documento, baixado do Google.
    const atalhos = itens.filter((i) => ehAtalhoDoGoogle(i.nome));
    if (atalhos.length > 0) {
      itens = itens.filter((i) => !ehAtalhoDoGoogle(i.nome));
      if (!googleConfigurado) {
        problemas.push(
          `${atalhos.length} atalho(s) do Google Docs (${atalhos.slice(0, 2).map((a) => `"${a.nome}"`).join(', ')}) — `
          + 'abra no Drive e use Arquivo › Fazer download, ou peça para ativarem a importação do Google Drive',
        );
      } else {
        try {
          const acesso = await entrarNoGoogle();
          for (const a of atalhos) {
            // Lê o id de dentro do atalho; se o app do Drive bloquear a leitura,
            // procura o documento pelo nome.
            let id = await idDoAtalho(await a.obter().catch(() => new File([], a.nome)));
            if (!id) {
              const achado = await acharPeloNome(acesso, a.nome, a.pastas.at(-1));
              if (achado?.aviso) problemas.push(achado.aviso);
              id = achado?.id ?? null;
            }
            if (!id) {
              problemas.push(
                `"${a.nome}": não achei esse documento no seu Google Drive — `
                + 'use "Importar do Google Drive" ou arraste da aba do Drive',
              );
              continue;
            }
            const { envio: doDrive, problemas: p } = await montarEnvio(acesso, [{ id }]);
            problemas.push(...p);
            itens.push(...doDrive.itens.map((i) => ({ ...i, pastas: a.pastas })));
          }
        } catch (e) {
          problemas.push(e instanceof Error ? e.message : 'não foi possível falar com o Google');
        }
      }
    }

    // Todas as pastas a garantir, inclusive as intermediárias, do raso ao fundo.
    const caminhos = new Map<string, string[]>();
    for (const c of [...entrada.pastas, ...itens.map((i) => i.pastas)]) {
      for (let n = 1; n <= c.length; n++) caminhos.set(c.slice(0, n).join('/'), c.slice(0, n));
    }
    const ordenados = [...caminhos.values()].sort((a, b) => a.length - b.length);

    if (itens.length === 0 && ordenados.length === 0) {
      if (problemas.length) notificar(`Nada foi enviado: ${problemas.slice(0, 3).join('; ')}.`, 'erro');
      return;
    }

    setEnvio({ feitos: 0, total: itens.length });
    let enviados = 0;
    let criadas = 0;
    try {
      // 1. As pastas, uma a uma: cada filha precisa do id da mãe.
      const idDe = new Map<string, string>([['', destino]]);
      for (const c of ordenados) {
        const pai = idDe.get(c.slice(0, -1).join('/'));
        if (!pai) continue; // a mãe falhou; o aviso dela já basta
        const res = await fetch('/api/documentos/pastas', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ nome: c.at(-1), paiId: pai, reutilizar: true }),
        });
        const dados = await res.json().catch(() => null);
        if (!res.ok || !dados?.id) {
          problemas.push(`pasta "${c.join('/')}": ${dados?.erro ?? 'não foi criada'}`);
          continue;
        }
        idDe.set(c.join('/'), dados.id);
        if (!dados.reaproveitada) criadas++;
      }

      // 2. Os arquivos, agrupados pela pasta de destino, em partes de até 50.
      const porPasta = new Map<string, ItemEnvio[]>();
      for (const i of itens) {
        const pastaId = idDe.get(i.pastas.join('/'));
        if (!pastaId) {
          problemas.push(`"${i.nome}" ficou sem pasta`);
          continue;
        }
        porPasta.set(pastaId, [...(porPasta.get(pastaId) ?? []), i]);
      }

      /** Roda `tarefa` sobre a lista com poucas de cada vez em paralelo. */
      const emLotes = async <T,>(lista: T[], tarefa: (x: T, i: number) => Promise<void>) => {
        let proximo = 0;
        const trabalhar = async (): Promise<void> => {
          const i = proximo++;
          if (i >= lista.length) return;
          await tarefa(lista[i], i);
          return trabalhar();
        };
        await Promise.all(Array.from({ length: Math.min(ENVIOS_SIMULTANEOS, lista.length) }, trabalhar));
      };

      for (const [pastaId, lista] of porPasta) {
        for (let k = 0; k < lista.length; k += MAXIMO_POR_ENVIO) {
          // Obtém os arquivos desta parte (do Drive, é aqui que baixa).
          const obtidos: (File | null)[] = new Array(Math.min(MAXIMO_POR_ENVIO, lista.length - k)).fill(null);
          await emLotes(lista.slice(k, k + MAXIMO_POR_ENVIO), async (item, i) => {
            try {
              const arquivo = await item.obter();
              if (arquivo.size > TAMANHO_MAXIMO_DOCUMENTO) {
                problemas.push(`"${item.nome}" passa de ${TAMANHO_MAXIMO_DOCUMENTO_TEXTO}`);
              } else {
                obtidos[i] = arquivo;
              }
            } catch (e) {
              problemas.push(e instanceof Error ? e.message : `"${item.nome}" não pôde ser lido`);
            }
            if (!obtidos[i]) setEnvio((e) => e && { ...e, feitos: e.feitos + 1 });
          });
          const parte = obtidos.filter((a): a is File => a !== null);
          if (parte.length === 0) continue;

          const res = await fetch('/api/documentos/envio', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ arquivos: parte.map((a) => ({ nome: a.name, tamanho: a.size })) }),
          });
          const links: { chave: string; url: string }[] | { erro?: string } = await res.json().catch(() => ({}));
          if (!res.ok || !Array.isArray(links)) {
            problemas.push(`${parte.length} arquivo(s): ${(links as { erro?: string }).erro ?? 'envio recusado'}`);
            setEnvio((e) => e && { ...e, feitos: e.feitos + parte.length });
            continue;
          }

          // Sobe em lotes pequenos: dezenas de PUTs de uma vez travam a conexão.
          const subiu: boolean[] = new Array(parte.length).fill(false);
          await emLotes(parte, async (arquivo, i) => {
            const r = await fetch(links[i].url, { method: 'PUT', body: arquivo }).catch(() => null);
            if (r?.ok) subiu[i] = true;
            else problemas.push(`"${arquivo.name}" não subiu`);
            setEnvio((e) => e && { ...e, feitos: e.feitos + 1 });
          });

          const registrar = parte.flatMap((a, i) => (subiu[i]
            ? [{ chave: links[i].chave, nome: a.name, tipo: a.type }] : []));
          if (registrar.length === 0) continue;
          const registro = await fetch('/api/documentos', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ pastaId, arquivos: registrar }),
          });
          const dados = await registro.json().catch(() => null);
          if (!registro.ok) {
            problemas.push(`${registrar.length} arquivo(s): ${dados?.erro ?? 'não foram registrados'}`);
            continue;
          }
          enviados += registrar.length;
        }
      }
    } catch (e) {
      problemas.push(e instanceof Error ? e.message : 'falha inesperada');
    } finally {
      setEnvio(null);
    }

    const feito = [
      enviados > 0 ? `${enviados} ${enviados === 1 ? 'arquivo enviado' : 'arquivos enviados'}` : '',
      criadas > 0 ? `${criadas} ${criadas === 1 ? 'pasta criada' : 'pastas criadas'}` : '',
    ].filter(Boolean).join(' e ');
    if (problemas.length === 0) {
      notificar(`${feito || 'Nada novo para enviar'}.`, 'ok');
    } else {
      const lista = problemas.slice(0, 3).join('; ') + (problemas.length > 3 ? ` e mais ${problemas.length - 3}` : '');
      notificar(`${feito ? `${feito}. ` : ''}Não foi possível: ${lista}.`, 'erro');
    }
    await Promise.all([carregarPastas(), carregarDocumentos()]);
  }

  /**
   * Traz do Google Drive: login no Google, seletor do Google, e o que foi
   * escolhido (arquivos ou pastas inteiras) entra na pasta aberta.
   * `ids` pula o seletor — usado quando links do Drive são arrastados.
   */
  async function importarDoDrive(ids?: string[]) {
    if (!pastaAtual) {
      notificar('Abra uma pasta para trazer os arquivos para ela.', 'info');
      return;
    }
    if (!googleConfigurado || (!ids && !seletorConfigurado)) {
      notificar(
        googleConfigurado
          ? 'O seletor do Google ainda não foi ativado. Por enquanto, arraste os arquivos ou pastas '
            + 'de uma aba do Google Drive direto para esta lista.'
          : 'A importação do Google Drive ainda não foi ativada. Por enquanto, baixe pelo Drive '
            + '(botão direito › Fazer download) e envie o arquivo ou a pasta baixada.',
        'info',
      );
      return;
    }
    try {
      const acesso = await entrarNoGoogle();
      const escolhidos = ids ? ids.map((id) => ({ id })) : await escolherNoDrive(acesso);
      if (escolhidos.length === 0) return;
      setLendoDrive(0);
      const { envio: doDrive, problemas } = await montarEnvio(acesso, escolhidos, setLendoDrive);
      setLendoDrive(null);
      await enviar(doDrive, problemas);
    } catch (e) {
      setLendoDrive(null);
      notificar(e instanceof Error ? e.message : 'Não foi possível importar do Google Drive.', 'erro');
    }
  }

  const edita = completo || podeEditarAlgo;
  const edicao: AcoesDeEdicao | null = edita
    ? {
        aoNovaSubpasta: (id) => novaPasta(id),
        aoRenomearPasta: renomearPasta,
        aoExcluirPasta: excluirPasta,
        aoDuplicarPasta: duplicarPasta,
        aoPersonalizar: personalizar,
        aoRenomearDocumento: renomearDocumento,
        aoExcluirDocumento: excluirDocumento,
        aoDuplicarDocumento: duplicarDocumento,
        aoCompartilhar: setCompartilhando,
        aoMover: setMovendo,
      }
    : null;

  /** Abre o balão de cor e emoji num ponto da tela. Nulo no modo só leitura. */
  const abrirAparencia: AbrirAparencia | null = edita
    ? (pasta, ponto) => { if (pode.alterarPasta(pasta)) setAparencia({ pastaId: pasta.id, ...ponto }); }
    : null;

  /** O que a árvore, a lista e a grade precisam para arrastar e soltar. */
  const arraste: Arraste | null = edita
    ? { comecar: comecarArraste, terminar: terminarArraste, soltavel, alvo: alvoArraste }
    : null;

  /* ── Render ───────────────────────────────────────────────────────────── */

  // Na raiz do modo compartilhado também aparecem os arquivos recebidos avulsos.
  const docsDaVez = buscando
    ? resultados
    : !completo && aba === 'pastas' && pastaAtual === null ? avulsos : documentos;
  const vazioNaPasta =
    !buscando && aba === 'pastas' && !carregandoDocs && subpastas.length === 0 && docsDaVez.length === 0;
  const podeEnviar = aba === 'pastas' && pastaAtual !== null && !buscando && pode.criarEm(pastaAtual);
  const podeCriarAqui = aba === 'pastas' && pode.criarEm(pastaAtual);
  const nomeDaRaiz = completo ? 'Documentos' : 'Liberados para você';

  return (
    <div className="arq">
      <div className="arq-topo">
        <div>
          <h1 className="saudacao">Documentos</h1>
          <p className="saudacao-sub">
            {modo === 'compartilhado'
              ? 'As pastas e os arquivos liberados para você.'
              : 'As pastas da MSA, guardadas no Radar.'}
          </p>
        </div>

        <div className="arq-topo-direita">
          <div className="arq-busca">
            <IconeBusca size={17} />
            <input
              className="entrada"
              placeholder="Buscar arquivos pelo nome…"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
          </div>
        </div>
      </div>

      {modo && (
        <nav className="arq-abas" role="tablist">
          {([
            ['pastas', 'Pastas', 0],
            ['recentes', 'Recentes', 0],
            // Só aparece quando alguém compartilhou algo com a pessoa.
            ...(completo && (qtdComigo > 0 || aba === 'compartilhados')
              ? [['compartilhados', 'Compartilhados comigo', qtdComigo]] : []),
            ...(completo ? [['permissoes', 'Permissões', 0]] : []),
          ] as [Aba, string, number][]).map(([id, rotulo, contagem]) => (
            <button
              key={id}
              role="tab"
              aria-selected={aba === id}
              className={`arq-aba${aba === id ? ' ativa' : ''}`}
              onClick={() => { setAba(id); setSelecao(null); setBusca(''); }}
            >
              {rotulo}
              {contagem > 0 && <span className="arq-aba-conta">{contagem}</span>}
            </button>
          ))}
        </nav>
      )}

      <div className="arq-acoes-barra" hidden={aba === 'permissoes'}>
        {edita && (
          <>
            <button
              className="btn btn-primario"
              onClick={() => novaPasta()}
              disabled={!podeCriarAqui}
              title={podeCriarAqui ? undefined : 'Abra uma pasta em que você pode criar coisas'}
            >
              <IconeMais size={17} /> Nova pasta
            </button>
            <button
              className="btn btn-secundario"
              onClick={() => entradaArquivo.current?.click()}
              disabled={!podeEnviar || envio !== null}
              title={podeEnviar ? undefined : 'Abra uma pasta para enviar arquivos para ela'}
            >
              <IconeEnviar size={17} />
              {envio ? `Enviando ${envio.feitos} de ${envio.total}…` : 'Enviar arquivos'}
            </button>
            <button
              className="btn btn-secundario"
              onClick={() => entradaPasta.current?.click()}
              disabled={!podeEnviar || envio !== null}
              title={podeEnviar
                ? 'Envia uma pasta do computador com tudo o que há dentro (também dá para arrastar)'
                : 'Abra uma pasta para enviar arquivos para ela'}
            >
              <IconePasta size={17} /> Enviar pasta
            </button>
            <button
              className="btn btn-secundario"
              onClick={() => importarDoDrive()}
              disabled={!podeEnviar || envio !== null || lendoDrive !== null}
              title={podeEnviar
                ? 'Trazer arquivos e pastas do Google Drive (Docs e Planilhas viram Word e Excel)'
                : 'Abra uma pasta para trazer os arquivos para ela'}
            >
              <LogoDrive size={17} />
              {lendoDrive !== null ? `Lendo o Drive… ${lendoDrive}` : 'Importar do Google Drive'}
            </button>
            <input
              ref={entradaArquivo}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                const escolhidos = lerSelecao(e.target.files ?? []);
                e.target.value = '';
                void enviar(escolhidos);
              }}
            />
            <input
              ref={entradaPasta}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                const escolhidos = lerSelecao(e.target.files ?? []);
                e.target.value = '';
                void enviar(escolhidos);
              }}
            />
          </>
        )}

        <div className="arq-visao">
          <button
            className={`arq-visao-btn${!emGrade ? ' ativa' : ''}`}
            onClick={() => setEmGrade(false)}
            aria-label="Ver em lista" title="Ver em lista"
          >
            <IconeLista size={17} />
          </button>
          <button
            className={`arq-visao-btn${emGrade ? ' ativa' : ''}`}
            onClick={() => setEmGrade(true)}
            aria-label="Ver em grade" title="Ver em grade"
          >
            <IconeGrade size={17} />
          </button>
        </div>
      </div>

      {aba === 'permissoes' && completo ? (
        pastas === null ? (
          <div className="vazio"><p className="vazio-texto">Carregando…</p></div>
        ) : (
          <PermissoesDocumentos
            sessaoId={sessaoId ?? null}
            pastas={pastas}
            filhasDe={filhasDe}
            caminhoDe={caminhoDe}
            notificar={notificar}
          />
        )
      ) : (
      <div className={`arq-corpo${selecao ? ' com-painel' : ''}`}>
        <aside className="arq-lateral">
          <div className="arq-bloco">
            <div className="arq-bloco-titulo simples arq-bloco-titulo-acao">
              <span>{completo ? 'Pastas' : 'Liberados para você'}</span>
              {completo && (
                <button
                  className="btn-icone arq-no-mais"
                  onClick={() => novaPasta(null)}
                  aria-label="Nova pasta no primeiro nível"
                  title="Nova pasta no primeiro nível"
                >
                  <IconeMais size={15} />
                </button>
              )}
            </div>
            {pastas === null ? (
              <p className="arq-painel-vazio">Carregando…</p>
            ) : (
              <Arvore
                paiId={null}
                filhasDe={filhasDe}
                pastaAtual={aba === 'pastas' ? pastaAtual : undefined}
                abertas={abertas}
                aoAbrir={abrirPasta}
                aoNovaSubpasta={edita ? (id) => novaPasta(id) : null}
                aoAparencia={abrirAparencia}
                arraste={arraste}
                pode={pode}
                aoAlternar={(id) => setAbertas((a) => {
                  const nova = new Set(a);
                  if (nova.has(id)) nova.delete(id); else nova.add(id);
                  return nova;
                })}
              />
            )}
            {completo && (
              <ul className="arq-arvore arq-arvore-extra">
                <li>
                  <button className="arq-no-rotulo" onClick={() => { setAba('recentes'); setSelecao(null); }}>
                    <IconeRelogio size={16} /> Recentes
                  </button>
                </li>
                {qtdComigo > 0 && (
                  <li>
                    <button
                      className="arq-no-rotulo"
                      onClick={() => { setAba('compartilhados'); setSelecao(null); setBusca(''); }}
                    >
                      <IconeEquipe size={16} /> Compartilhados comigo
                      <span className="arq-aba-conta">{qtdComigo}</span>
                    </button>
                  </li>
                )}
              </ul>
            )}
          </div>

          {armazenamento && (
            <div className="arq-armazenamento">
              <div className="arq-armazenamento-topo">Armazenamento</div>
              <div className="arq-armazenamento-texto">
                {tamanhoDocumento(armazenamento.bytes)} em {armazenamento.arquivos.toLocaleString('pt-BR')}{' '}
                {armazenamento.arquivos === 1 ? 'arquivo' : 'arquivos'}
              </div>
            </div>
          )}
        </aside>

        <section
          className={`arq-lista-area${arrastando ? ' arq-soltar' : ''}`}
          onDragOver={(e) => {
            const tipos = e.dataTransfer.types;
            // Arquivos do computador, ou links arrastados de uma aba do Google Drive.
            if (!podeEnviar || (!tipos.includes('Files') && !tipos.includes('text/uri-list'))) return;
            e.preventDefault();
            setArrastando(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastando(false);
          }}
          onDrop={(e) => {
            const tipos = e.dataTransfer.types;
            if (!podeEnviar || (!tipos.includes('Files') && !tipos.includes('text/uri-list'))) return;
            e.preventDefault();
            setArrastando(false);
            if (envio || lendoDrive !== null) {
              notificar('Espere o envio atual terminar.', 'info');
              return;
            }
            // Arrastado de uma aba do Google Drive: chegam links, não arquivos.
            if (!tipos.includes('Files')) {
              const ids = idsEmLinks(e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain'));
              if (ids.length === 0) {
                notificar('O que foi arrastado não é um arquivo nem um link do Google Drive.', 'info');
                return;
              }
              void importarDoDrive(ids);
              return;
            }
            // Lido aqui, antes de qualquer await: depois o navegador esvazia o dataTransfer.
            const lendo = lerArrastados(e.dataTransfer);
            void lendo.then(enviar).catch(() => notificar('Não foi possível ler o que foi arrastado.', 'erro'));
          }}
        >
          {buscando ? (
            <div className="arq-caminho">
              <span className="arq-caminho-item atual">
                {resultados.length} {resultados.length === 1 ? 'resultado' : 'resultados'} para “{busca.trim()}”
              </span>
            </div>
          ) : aba === 'recentes' ? (
            <div className="arq-caminho">
              <span className="arq-caminho-item atual">Últimos arquivos que entraram</span>
            </div>
          ) : aba === 'compartilhados' ? (
            <div className="arq-caminho">
              <span className="arq-caminho-item atual">O que compartilharam com você</span>
            </div>
          ) : (
            <div className="arq-caminho">
              <button
                className={`arq-caminho-item${alvoArraste === null ? ' arq-alvo' : ''}`}
                onClick={() => abrirPasta(null)}
                {...soltavel(null)}
              >
                {nomeDaRaiz}
              </button>
              {caminho.map((p) => (
                <span key={p.id} className="arq-caminho-parte">
                  <IconeDireita size={14} />
                  <button
                    className={`arq-caminho-item${p.id === pastaAtual ? ' atual' : ''}${alvoArraste === p.id ? ' arq-alvo' : ''}`}
                    onClick={() => abrirPasta(p.id)}
                    {...soltavel(p.id)}
                  >
                    {p.emoji ? `${p.emoji} ` : ''}{p.nome}
                  </button>
                </span>
              ))}
            </div>
          )}

          {pastas === null ? (
            <div className="vazio"><p className="vazio-texto">Carregando…</p></div>
          ) : mostrarComigo && !buscando ? (
            <ListaComigo
              rotuloPor={completo ? 'Compartilhado por' : 'Liberado por'}
              itens={comigo}
              selecao={selecao}
              aoAbrirPasta={abrirPasta}
              aoSelecionar={setSelecao}
              aoAbrirArquivo={abrirArquivo}
            />
          ) : vazioNaPasta ? (
            <div className="vazio">
              <div className="vazio-icone">📁</div>
              <div className="vazio-titulo">Pasta vazia</div>
              <p className="vazio-texto">
                {!podeCriarAqui
                  ? 'Não há nada aqui ainda.'
                  : pastaAtual
                    ? 'Crie uma subpasta ou arraste arquivos para cá.'
                    : 'Crie a primeira pasta para começar.'}
              </p>
              {podeCriarAqui && (
                <button className="btn btn-secundario" onClick={() => novaPasta()}>
                  <IconeMais size={16} /> Nova pasta
                </button>
              )}
            </div>
          ) : emGrade ? (
            <Grade
              pastas={buscando ? [] : subpastas}
              documentos={docsDaVez}
              arraste={arraste}
              aoAparencia={abrirAparencia}
              pode={pode}
              selecao={selecao}
              aoAbrirPasta={abrirPasta}
              aoSelecionar={setSelecao}
              aoAbrirArquivo={abrirArquivo}
            />
          ) : (
            <Tabela
              pastas={buscando ? [] : subpastas}
              documentos={docsDaVez}
              mostrarLocal={buscando || aba === 'recentes'}
              caminhoDe={caminhoDe}
              arraste={arraste}
              aoAparencia={abrirAparencia}
              pode={pode}
              selecao={selecao}
              aoAbrirPasta={abrirPasta}
              aoSelecionar={setSelecao}
              carregando={carregandoDocs}
              aoAbrirArquivo={abrirArquivo}
            />
          )}
        </section>

        {selecao && (
          <PainelArquivo
            selecao={selecao}
            caminho={caminhoDe(selecao.tipo === 'pasta' ? selecao.pasta.paiId : selecao.documento.pastaId)}
            totais={selecao.tipo === 'pasta' ? totaisDe(selecao.pasta.id) : null}
            aoFechar={() => setSelecao(null)}
            aoAbrirPasta={abrirPasta}
            edicao={edicao}
            permite={selecao.tipo === 'pasta'
              ? {
                  alterar: pode.alterarPasta(selecao.pasta),
                  criarDentro: pode.criarEm(selecao.pasta.id),
                  gerir: completo,
                }
              : { alterar: pode.alterarDocumento(selecao.documento), criarDentro: false, gerir: completo }}
            aoAbrirNoEditor={selecao.tipo === 'documento' && ehTextoEditavel(selecao.documento.nome)
              && selecao.documento.tamanho <= TAMANHO_MAXIMO_TEXTO
              ? setEditando : null}
          />
        )}
      </div>
      )}

      {compartilhando && (
        <ModalCompartilhar
          alvo={compartilhando.tipo === 'pasta'
            ? { pastaId: compartilhando.pasta.id }
            : { documentoId: compartilhando.documento.id }}
          nome={compartilhando.tipo === 'pasta' ? compartilhando.pasta.nome : compartilhando.documento.nome}
          notificar={notificar}
          aoFechar={() => setCompartilhando(null)}
          aoSalvar={(quantos) => {
            if (compartilhando.tipo === 'pasta') {
              trocarPasta(compartilhando.pasta.id, { compartilhadaCom: quantos });
            } else {
              trocarDocumento({ ...compartilhando.documento, compartilhadoCom: quantos });
            }
            setCompartilhando(null);
          }}
        />
      )}

      {aparencia && porId.get(aparencia.pastaId) && (
        <PopoverAparencia
          pasta={porId.get(aparencia.pastaId)!}
          ancora={{ x: aparencia.x, y: aparencia.y }}
          aoMudar={(m) => personalizar(porId.get(aparencia.pastaId)!, m)}
          aoFechar={() => setAparencia(null)}
        />
      )}

      {editando && (
        <ModalEditorTexto
          documento={editando}
          notificar={notificar}
          aoFechar={() => setEditando(null)}
          aoSalvar={({ tamanho, modificadoEm }) => {
            const atualizado = { ...editando, tamanho, modificadoEm };
            setEditando(atualizado);
            trocarDocumento(atualizado);
          }}
        />
      )}

      {movendo && pastas && (
        <ModalMover
          nome={movendo.tipo === 'pasta' ? movendo.pasta.nome : movendo.documento.nome}
          ehPasta={movendo.tipo === 'pasta'}
          origemId={origemDe(movendo)}
          bloqueadas={movendo.tipo === 'pasta' ? subarvoreDe(movendo.pasta.id) : new Set()}
          pastas={pastas}
          filhasDe={filhasDe}
          caminhoDe={caminhoDe}
          aoFechar={() => setMovendo(null)}
          aoMover={async (destino) => {
            if (await moverItem(movendo, destino)) setMovendo(null);
          }}
        />
      )}
    </div>
  );
}

/** Abre o balão de cor e emoji da pasta no ponto indicado da tela. */
type AbrirAparencia = (pasta: PastaUI, ponto: { x: number; y: number }) => void;

/** Botão direito sobre uma pasta abre o balão onde o cursor está. */
function menuDeContexto(aoAparencia: AbrirAparencia | null, pasta: PastaUI) {
  if (!aoAparencia) return {};
  return {
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      aoAparencia(pasta, { x: e.clientX, y: e.clientY });
    },
  };
}

/** Arrastar e soltar entre lista, grade, árvore e caminho. Nulo no modo só leitura. */
type Arraste = {
  comecar: (e: React.DragEvent, s: Selecao) => void;
  terminar: () => void;
  soltavel: (destinoId: string | null) => Partial<
    Pick<React.HTMLAttributes<HTMLElement>, 'onDragOver' | 'onDragLeave' | 'onDrop'>
  >;
  /** Pasta destacada sob o cursor (null = raiz, undefined = nenhuma). */
  alvo: string | null | undefined;
};

/* ══ Árvore lateral ══════════════════════════════════════════════════════ */

function Arvore({
  paiId, filhasDe, pastaAtual, abertas, aoAbrir, aoAlternar, aoNovaSubpasta, aoAparencia, arraste,
  pode,
}: {
  paiId: string | null;
  filhasDe: (id: string | null) => PastaUI[];
  pastaAtual: string | null | undefined;
  abertas: Set<string>;
  aoAbrir: (id: string) => void;
  aoAlternar: (id: string) => void;
  /** Nulo no modo só leitura: o "+" de cada pasta some. */
  aoNovaSubpasta: ((paiId: string) => void) | null;
  aoAparencia: AbrirAparencia | null;
  arraste: Arraste | null;
  pode: Pode;
}) {
  const filhas = filhasDe(paiId);
  if (filhas.length === 0) return null;

  return (
    <ul className={paiId === null ? 'arq-arvore' : 'arq-arvore-filhos'}>
      {filhas.map((p) => {
        const temFilhas = filhasDe(p.id).length > 0;
        const aberta = abertas.has(p.id);
        return (
          <li key={p.id}>
            <div
              className={`arq-no${pastaAtual === p.id ? ' ativo' : ''}${arraste?.alvo === p.id ? ' arq-alvo' : ''}`}
              {...arraste?.soltavel(p.id)}
              {...menuDeContexto(pode.alterarPasta(p) ? aoAparencia : null, p)}
            >
              <button
                className="arq-no-seta"
                onClick={() => aoAlternar(p.id)}
                aria-label={aberta ? 'Recolher' : 'Expandir'}
                style={temFilhas ? undefined : { visibility: 'hidden' }}
              >
                {aberta ? <IconeBaixo size={14} /> : <IconeDireita size={14} />}
              </button>
              <button
                className="arq-no-rotulo"
                onClick={() => aoAbrir(p.id)}
                title={p.nome}
                draggable={Boolean(arraste) && pode.alterarPasta(p)}
                onDragStart={arraste ? (e) => arraste.comecar(e, { tipo: 'pasta', pasta: p }) : undefined}
                onDragEnd={arraste?.terminar}
              >
                <IconeDePasta pasta={p} />
                <span className="arq-no-texto">{p.nome}</span>
              </button>
              {aoAparencia && pode.alterarPasta(p) && (
                <button
                  className="btn-icone arq-no-mais"
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    aoAparencia(p, { x: r.left, y: r.bottom + 6 });
                  }}
                  aria-label={`Cor e emoji de ${p.nome}`}
                  title="Cor e emoji (ou clique com o botão direito na pasta)"
                >
                  <IconePaleta size={14} />
                </button>
              )}
              {aoNovaSubpasta && pode.criarEm(p.id) && (
                <button
                  className="btn-icone arq-no-mais"
                  onClick={() => aoNovaSubpasta(p.id)}
                  aria-label={`Nova pasta dentro de ${p.nome}`}
                  title="Nova pasta aqui dentro"
                >
                  <IconeMais size={14} />
                </button>
              )}
            </div>
            {aberta && temFilhas && (
              <Arvore
                paiId={p.id}
                filhasDe={filhasDe}
                pastaAtual={pastaAtual}
                abertas={abertas}
                aoAbrir={aoAbrir}
                aoAlternar={aoAlternar}
                aoNovaSubpasta={aoNovaSubpasta}
                aoAparencia={aoAparencia}
                arraste={arraste}
                pode={pode}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** O ícone pequeno da árvore: emoji, se houver; senão a pasta na cor escolhida. */
function IconeDePasta({ pasta }: { pasta: PastaUI }) {
  if (pasta.emoji) return <span className="arq-no-emoji" aria-hidden="true">{pasta.emoji}</span>;
  return <ArquivoIcone tipo="pasta" size={11} corPasta={pasta.cor} />;
}

/* ══ Lista ═══════════════════════════════════════════════════════════════ */

/** Selo "No Google" nos arquivos que a própria pessoa está editando lá. */
function SeloNoGoogle({ documentoId }: { documentoId: string }) {
  const { edicoes } = useEdicaoGoogle();
  if (!edicoes.some((e) => e.documentoId === documentoId)) return null;
  return <span className="arq-selo-google" title="Em edição no Google — salva aqui sozinho">No Google</span>;
}

function SeloCompartilhado({ quantos }: { quantos: number }) {
  if (quantos <= 0) return null;
  return (
    <span className="arq-selo-compartilhado" title={`Compartilhado com ${quantos} ${quantos === 1 ? 'pessoa' : 'pessoas'}`}>
      <IconeEquipe size={13} /> {quantos}
    </span>
  );
}

function Tabela({
  pastas, documentos, mostrarLocal, caminhoDe, arraste, aoAparencia, pode, selecao, aoAbrirPasta,
  aoSelecionar, carregando, aoAbrirArquivo,
}: {
  aoAbrirArquivo: (d: DocumentoUI) => void;
  pastas: PastaUI[];
  documentos: DocumentoUI[];
  mostrarLocal: boolean;
  caminhoDe: (id: string | null) => PastaUI[];
  arraste: Arraste | null;
  aoAparencia: AbrirAparencia | null;
  pode: Pode;
  selecao: Selecao | null;
  aoAbrirPasta: (id: string) => void;
  aoSelecionar: (s: Selecao) => void;
  carregando: boolean;
}) {
  if (pastas.length === 0 && documentos.length === 0) {
    return (
      <div className="vazio">
        <div className="vazio-icone">📄</div>
        <div className="vazio-titulo">{carregando ? 'Carregando…' : 'Nada por aqui'}</div>
        {!carregando && <p className="vazio-texto">Nenhum arquivo encontrado.</p>}
      </div>
    );
  }

  return (
    <div className="tabela-envolvente">
      <table className="tabela arq-tabela">
        <thead>
          <tr>
            <th>Nome</th>
            {mostrarLocal && <th className="col-estreita">Pasta</th>}
            <th className="col-estreita">Modificado</th>
            <th className="col-estreita">Tamanho</th>
            <th className="col-estreita" />
          </tr>
        </thead>
        <tbody>
          {pastas.map((p) => (
            <tr
              key={p.id}
              className={`linha-clicavel${selecao?.tipo === 'pasta' && selecao.pasta.id === p.id ? ' arq-linha-ativa' : ''}${arraste?.alvo === p.id ? ' arq-alvo' : ''}`}
              onClick={() => aoAbrirPasta(p.id)}
              draggable={Boolean(arraste) && pode.alterarPasta(p)}
              onDragStart={arraste ? (e) => arraste.comecar(e, { tipo: 'pasta', pasta: p }) : undefined}
              onDragEnd={arraste?.terminar}
              {...arraste?.soltavel(p.id)}
              {...menuDeContexto(pode.alterarPasta(p) ? aoAparencia : null, p)}
            >
              <td>
                <span className="arq-nome-celula">
                  <ArquivoIcone tipo="pasta" size={17} corPasta={p.cor} emoji={p.emoji} />
                  <span className="arq-nome">{p.nome}</span>
                  <SeloCompartilhado quantos={p.compartilhadaCom} />
                </span>
              </td>
              {mostrarLocal && <td className="col-estreita" />}
              <td className="col-estreita texto-suave">{dataDocumento(p.atualizadoEm)}</td>
              <td className="col-estreita texto-suave">—</td>
              <td className="col-estreita">
                <button
                  className="btn-icone"
                  onClick={(e) => { e.stopPropagation(); aoSelecionar({ tipo: 'pasta', pasta: p }); }}
                  aria-label={`Detalhes e ações de ${p.nome}`}
                  title="Detalhes e ações"
                >
                  <IconeMaisTres size={17} />
                </button>
              </td>
            </tr>
          ))}
          {documentos.map((d) => (
            <tr
              key={d.id}
              className={`linha-clicavel${selecao?.tipo === 'documento' && selecao.documento.id === d.id ? ' arq-linha-ativa' : ''}`}
              onClick={() => aoSelecionar({ tipo: 'documento', documento: d })}
              onDoubleClick={() => aoAbrirArquivo(d)}
              draggable={Boolean(arraste) && pode.alterarDocumento(d)}
              onDragStart={arraste ? (e) => arraste.comecar(e, { tipo: 'documento', documento: d }) : undefined}
              onDragEnd={arraste?.terminar}
            >
              <td>
                <span className="arq-nome-celula">
                  <ArquivoIcone tipo={tipoVisual(d.nome, d.tipo)} size={17} />
                  <span className="arq-nome">{d.nome}</span>
                  <SeloNoGoogle documentoId={d.id} />
                  <SeloCompartilhado quantos={d.compartilhadoCom} />
                </span>
              </td>
              {mostrarLocal && (
                <td className="col-estreita texto-suave">
                  <button
                    className="arq-link-pasta"
                    onClick={(e) => { e.stopPropagation(); aoAbrirPasta(d.pastaId); }}
                  >
                    {caminhoDe(d.pastaId).at(-1)?.nome ?? '—'}
                  </button>
                </td>
              )}
              <td className="col-estreita texto-suave">{dataDocumento(d.modificadoEm)}</td>
              <td className="col-estreita texto-suave">{tamanhoDocumento(d.tamanho)}</td>
              <td className="col-estreita">
                <button
                  className="btn-icone"
                  onClick={(e) => { e.stopPropagation(); aoSelecionar({ tipo: 'documento', documento: d }); }}
                  aria-label={`Detalhes e ações de ${d.nome}`}
                  title="Detalhes e ações"
                >
                  <IconeMaisTres size={17} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ══ Compartilhados comigo ═══════════════════════════════════════════════ */

function ListaComigo({
  rotuloPor, itens, selecao, aoAbrirPasta, aoSelecionar, aoAbrirArquivo,
}: {
  aoAbrirArquivo: (d: DocumentoUI) => void;
  rotuloPor: string;
  itens: CompartilhadoComigo[] | null;
  selecao: Selecao | null;
  aoAbrirPasta: (id: string) => void;
  aoSelecionar: (s: Selecao) => void;
}) {
  if (itens === null) return <div className="vazio"><p className="vazio-texto">Carregando…</p></div>;
  if (itens.length === 0) {
    return (
      <div className="vazio">
        <div className="vazio-icone">🤝</div>
        <div className="vazio-titulo">Nada por aqui ainda</div>
        <p className="vazio-texto">Quando alguém compartilhar uma pasta ou um arquivo, ele aparece aqui.</p>
      </div>
    );
  }

  return (
    <div className="tabela-envolvente">
      <table className="tabela arq-tabela">
        <thead>
          <tr>
            <th>Nome</th>
            <th className="col-estreita">{rotuloPor}</th>
            <th className="col-estreita">Em</th>
            <th className="col-estreita">Tamanho</th>
            <th className="col-estreita" />
          </tr>
        </thead>
        <tbody>
          {itens.map((i) => i.tipo === 'pasta' ? (
            <tr
              key={`p-${i.pasta.id}`}
              className={`linha-clicavel${selecao?.tipo === 'pasta' && selecao.pasta.id === i.pasta.id ? ' arq-linha-ativa' : ''}`}
              onClick={() => aoAbrirPasta(i.pasta.id)}
            >
              <td>
                <span className="arq-nome-celula">
                  <ArquivoIcone tipo="pasta" size={17} corPasta={i.pasta.cor} emoji={i.pasta.emoji} />
                  <span className="arq-nome">{i.pasta.nome}</span>
                </span>
              </td>
              <td className="col-estreita texto-suave">{i.por}</td>
              <td className="col-estreita texto-suave">{dataDocumento(i.em)}</td>
              <td className="col-estreita texto-suave">
                {i.pasta.arquivos} {i.pasta.arquivos === 1 ? 'arquivo' : 'arquivos'}
              </td>
              <td className="col-estreita">
                <button
                  className="btn-icone"
                  onClick={(e) => { e.stopPropagation(); aoSelecionar({ tipo: 'pasta', pasta: i.pasta }); }}
                  aria-label={`Detalhes de ${i.pasta.nome}`}
                  title="Detalhes"
                >
                  <IconeMaisTres size={17} />
                </button>
              </td>
            </tr>
          ) : (
            <tr
              key={`d-${i.documento.id}`}
              className={`linha-clicavel${selecao?.tipo === 'documento' && selecao.documento.id === i.documento.id ? ' arq-linha-ativa' : ''}`}
              onClick={() => aoSelecionar({ tipo: 'documento', documento: i.documento })}
              onDoubleClick={() => aoAbrirArquivo(i.documento)}
            >
              <td>
                <span className="arq-nome-celula">
                  <ArquivoIcone tipo={tipoVisual(i.documento.nome, i.documento.tipo)} size={17} />
                  <span className="arq-nome">{i.documento.nome}</span>
                </span>
              </td>
              <td className="col-estreita texto-suave">{i.por}</td>
              <td className="col-estreita texto-suave">{dataDocumento(i.em)}</td>
              <td className="col-estreita texto-suave">{tamanhoDocumento(i.documento.tamanho)}</td>
              <td className="col-estreita">
                <button
                  className="btn-icone"
                  onClick={(e) => { e.stopPropagation(); aoSelecionar({ tipo: 'documento', documento: i.documento }); }}
                  aria-label={`Detalhes de ${i.documento.nome}`}
                  title="Detalhes"
                >
                  <IconeMaisTres size={17} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ══ Grade ═══════════════════════════════════════════════════════════════ */

function Grade({
  pastas, documentos, arraste, aoAparencia, pode, selecao, aoAbrirPasta, aoSelecionar, aoAbrirArquivo,
}: {
  aoAbrirArquivo: (d: DocumentoUI) => void;
  pastas: PastaUI[];
  documentos: DocumentoUI[];
  arraste: Arraste | null;
  aoAparencia: AbrirAparencia | null;
  pode: Pode;
  selecao: Selecao | null;
  aoAbrirPasta: (id: string) => void;
  aoSelecionar: (s: Selecao) => void;
}) {
  if (pastas.length === 0 && documentos.length === 0) {
    return (
      <div className="vazio">
        <div className="vazio-icone">📄</div>
        <div className="vazio-titulo">Nada por aqui</div>
      </div>
    );
  }
  return (
    <div className="arq-grade">
      {pastas.map((p) => (
        <div
          key={p.id}
          className={`arq-cartao-envolto${arraste?.alvo === p.id ? ' arq-alvo' : ''}`}
          {...arraste?.soltavel(p.id)}
          {...menuDeContexto(pode.alterarPasta(p) ? aoAparencia : null, p)}
        >
          <button
            className="arq-cartao"
            onClick={() => aoAbrirPasta(p.id)}
            draggable={Boolean(arraste) && pode.alterarPasta(p)}
            onDragStart={arraste ? (e) => arraste.comecar(e, { tipo: 'pasta', pasta: p }) : undefined}
            onDragEnd={arraste?.terminar}
          >
            <ArquivoIcone tipo="pasta" size={26} corPasta={p.cor} emoji={p.emoji} />
            <span className="arq-cartao-nome">{p.nome}</span>
            <span className="arq-cartao-meta">
              {p.arquivos} {p.arquivos === 1 ? 'arquivo' : 'arquivos'}
            </span>
          </button>
          <button
            className="btn-icone arq-cartao-menu"
            onClick={() => aoSelecionar({ tipo: 'pasta', pasta: p })}
            aria-label={`Detalhes e ações de ${p.nome}`}
            title="Detalhes e ações"
          >
            <IconeMaisTres size={16} />
          </button>
        </div>
      ))}
      {documentos.map((d) => (
        <button
          key={d.id}
          className={`arq-cartao${selecao?.tipo === 'documento' && selecao.documento.id === d.id ? ' ativo' : ''}`}
          onClick={() => aoSelecionar({ tipo: 'documento', documento: d })}
          onDoubleClick={() => aoAbrirArquivo(d)}
          draggable={Boolean(arraste) && pode.alterarDocumento(d)}
          onDragStart={arraste ? (e) => arraste.comecar(e, { tipo: 'documento', documento: d }) : undefined}
          onDragEnd={arraste?.terminar}
        >
          <ArquivoIcone tipo={tipoVisual(d.nome, d.tipo)} size={26} />
          <span className="arq-cartao-nome">{d.nome}</span>
          <span className="arq-cartao-meta">
            {tamanhoDocumento(d.tamanho)} · {dataDocumento(d.modificadoEm).slice(0, 10)}
          </span>
        </button>
      ))}
    </div>
  );
}
