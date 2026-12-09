'use client';

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Avatar } from '@/components/Avatar';
import { useDialogo } from '@/components/Dialogo';
import { MenuAcoes } from '@/components/MenuAcoes';
import {
  IconeBalao, IconeBusca, IconeClipe, IconeEquipe, IconeEncaminhar, IconeMandar, IconeResponder, IconeVideo, IconeEsquerda, IconeLapis, IconeLixeira,
  IconeAspas, IconeEmoji, IconeLink, IconeListaNumeros, IconeListaPontos, IconeMais, IconeMicrofone, IconeUsuarioMais, IconeX,
} from '@/components/icones';
import { ReacoesMensagem } from '@/components/chat/ReacoesMensagem';
import { SeletorEmoji } from '@/components/chat/SeletorEmoji';
import { SeletorReacao } from '@/components/chat/SeletorReacao';
import { SeletorGif } from '@/components/chat/SeletorGif';
import { TextoFormatado } from '@/components/chat/TextoFormatado';
import { CORES_TEXTO, mencionados } from '@/lib/formato';
import { criarSalaDoMeet, meetConfigurado } from '@/lib/google-meet';
import { EditorMensagem, type EditorHandle, type EstadoFormato } from '@/components/chat/EditorMensagem';
import { VisualizadorImagem } from '@/components/chat/VisualizadorImagem';
import { ComStatus, PontoStatus, SeletorStatus } from '@/components/chat/StatusChat';
import {
  ArquivoNaMensagem, pedirLinks, subirAoR2, useGravador, type ArquivoParaEnviar,
} from '@/components/chat/AnexosChat';
import { ModalEncaminhar } from '@/components/chat/ModalEncaminhar';
import { ModalGrupo } from '@/components/chat/ModalGrupo';
import { ModalPessoas } from '@/components/chat/ModalPessoas';
import { useChat, type AvisoChat } from '@/components/chat/ProvedorChat';
import {
  duracaoTexto, ehAudioGravado, ehImagem, MAXIMO_ARQUIVOS_POR_ENVIO, minhaReacao, nomeDoStatus, outraPessoa, previaDaMensagem,
  citacaoDe, MAXIMO_MENSAGENS_ENCAMINHAR, REACOES, TAMANHO_MAXIMO_MENSAGEM, tituloDaConversa, trocarReacao, type ConversaUI, type MensagemUI,
  type GifChat, type ReacaoUI,
} from '@/lib/chat';
import { formatarTamanho, TAMANHO_MAXIMO, TAMANHO_MAXIMO_TEXTO } from '@/lib/anexos';
import type { Notificar } from '@/lib/tipos';

/** Sem tempo real, a conversa aberta confere edições e mensagens novas neste ritmo. */
const INTERVALO_CONVERSA_MS = 10_000;
/** Mensagens seguidas da mesma pessoa, dentro deste intervalo, viram um bloco só. */
const JUNTAR_MS = 5 * 60_000;

export function TelaChat({
  notificar,
  controles,
}: {
  notificar: Notificar;
  /** Botões da bandeja (ampliar, fechar), no topo da lista e da conversa. */
  controles?: React.ReactNode;
}) {
  const chat = useChat();
  const [busca, setBusca] = useState('');
  const [modal, setModal] = useState<'direta' | 'grupo' | null>(null);

  if (!chat) return null;
  const { conversas, meuId, aberta, abrirConversa } = chat;
  const atual = conversas?.find((c) => c.id === aberta) ?? null;

  const termo = busca.trim().toLocaleLowerCase('pt-BR');
  const visiveis = (conversas ?? []).filter((c) => (
    !termo || tituloDaConversa(c, meuId).toLocaleLowerCase('pt-BR').includes(termo)
  ));

  async function abrirDireta(ids: string[]) {
    const res = await fetch('/api/chat/conversas', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tipo: 'DIRETA', usuarioId: ids[0] }),
    });
    const dados = await res.json().catch(() => null);
    if (!res.ok) { notificar(dados?.erro ?? 'Não foi possível abrir a conversa.', 'erro'); return false; }
    chat!.guardarConversa(dados);
    abrirConversa(dados.id);
  }

  async function criarGrupo(ids: string[], nome: string) {
    const res = await fetch('/api/chat/conversas', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tipo: 'GRUPO', nome, membros: ids }),
    });
    const dados = await res.json().catch(() => null);
    if (!res.ok) { notificar(dados?.erro ?? 'Não foi possível criar o grupo.', 'erro'); return false; }
    chat!.guardarConversa(dados);
    abrirConversa(dados.id);
    notificar(`Grupo "${nome}" criado.`, 'ok');
  }

  return (
    <div className={`chat${atual ? ' chat-com-aberta' : ''}`}>
      <aside className="chat-lista">
        <div className="chat-lista-topo">
          <div className="chat-lista-titulo">
            <h1 className="saudacao">Conversas</h1>
            {controles}
          </div>
          <SeletorStatus />
          <div className="chat-lista-botoes">
            <button className="btn btn-primario btn-pequeno" onClick={() => setModal('direta')}>
              <IconeMais size={15} /> Conversa
            </button>
            <button className="btn btn-secundario btn-pequeno" onClick={() => setModal('grupo')}>
              <IconeUsuarioMais size={15} /> Grupo
            </button>
          </div>
        </div>
        <div className="arq-busca arq-busca-lateral chat-busca">
          <IconeBusca size={15} />
          <input
            className="entrada"
            placeholder="Buscar conversa…"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>

        <ul className="chat-itens">
          {conversas === null ? (
            <li className="vazio"><p className="vazio-texto">Carregando…</p></li>
          ) : visiveis.length === 0 ? (
            <li className="vazio">
              <p className="vazio-texto">
                {termo ? 'Nenhuma conversa com esse nome.' : 'Nenhuma conversa ainda. Comece uma com alguém da equipe ou crie um grupo.'}
              </p>
            </li>
          ) : visiveis.map((c) => (
            <li key={c.id}>
              <button
                className={`chat-item${c.id === aberta || (chat.computador && !chat.ampla && chat.janelas.some((j) => j.id === c.id)) ? ' ativa' : ''}${c.naoLidas > 0 ? ' nao-lida' : ''}`}
                onClick={() => abrirConversa(c.id)}
              >
                <FotoConversa conversa={c} />
                <span className="chat-item-texto">
                  <span className="chat-item-linha">
                    <span className="chat-item-nome">{tituloDaConversa(c, meuId)}</span>
                    <span className="chat-item-hora">{horaCurta(c.ultima?.criadaEm ?? c.ultimaEm)}</span>
                  </span>
                  <span className="chat-item-linha">
                    <span className="chat-item-previa">{previaDaMensagem(c.ultima, meuId, c.tipo === 'GRUPO')}</span>
                    {c.mencoes > 0 && (
                      <span className="chat-item-mencao" title="Você foi mencionado" aria-label={`${c.mencoes} ${c.mencoes === 1 ? 'menção' : 'menções'} a você`}>@</span>
                    )}
                    {c.naoLidas > 0 && <span className="chat-item-conta">{c.naoLidas > 99 ? '99+' : c.naoLidas}</span>}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <section className="chat-painel">
        {atual ? (
          <Conversa key={atual.id} conversa={atual} notificar={notificar} controles={controles} />
        ) : (
          <div className="chat-vazio">
            <IconeBalao size={34} />
            <p className="vazio-titulo">Escolha uma conversa</p>
            <p className="vazio-texto">Ou comece uma nova com alguém da equipe.</p>
          </div>
        )}
      </section>

      {modal === 'direta' && (
        <ModalPessoas
          titulo="Nova conversa"
          subtitulo="Escolha com quem conversar."
          pessoas={chat.pessoas}
          excluir={[meuId]}
          multiplo={false}
          aoFechar={() => setModal(null)}
          aoConfirmar={abrirDireta}
        />
      )}
      {modal === 'grupo' && (
        <ModalPessoas
          titulo="Novo grupo"
          subtitulo="Você será o administrador: pode renomear, adicionar e remover pessoas."
          pessoas={chat.pessoas}
          excluir={[meuId]}
          multiplo
          pedirNome
          rotuloConfirmar="Criar grupo"
          aoFechar={() => setModal(null)}
          aoConfirmar={criarGrupo}
        />
      )}
    </div>
  );
}

function FotoConversa({ conversa }: { conversa: ConversaUI }) {
  const chat = useChat()!;
  if (conversa.tipo === 'GRUPO') {
    return <span className="avatar chat-avatar-grupo"><IconeEquipe size={18} /></span>;
  }
  const outra = outraPessoa(conversa, chat.meuId);
  const foto = <Avatar nome={outra?.nome ?? '?'} avatar={outra ? chat.avatarDe(outra.id) : null} />;
  return outra?.ativo ? <ComStatus id={outra.id}>{foto}</ComStatus> : foto;
}

/* ── Conversa aberta ───────────────────────────────────────────────────── */

export function Conversa({
  conversa, notificar, controles, visivel = true,
}: {
  conversa: ConversaUI;
  notificar: Notificar;
  controles?: React.ReactNode;
  /** Falso numa janela minimizada: continua montada (guarda o rascunho), mas não conta como lida. */
  visivel?: boolean;
}) {
  const chat = useChat()!;
  const visivelAgora = useRef(visivel);
  visivelAgora.current = visivel;
  const { confirmar, pedirTexto } = useDialogo();
  // Funções estáveis do provedor: depender delas não refaz os efeitos a cada mensagem.
  const { meuId, marcarLida, ouvir } = chat;
  const grupo = conversa.tipo === 'GRUPO';
  const outra = outraPessoa(conversa, meuId);
  const bloqueada = !grupo && (!outra || !outra.ativo);
  /** Quem dá para marcar com @: as pessoas ativas da conversa, menos eu. */
  const { avatarDe } = chat;
  const mencionaveis = useMemo(
    () => conversa.participantes
      .filter((p) => p.ativo && p.id !== meuId)
      .map((p) => ({ id: p.id, nome: p.nome, avatar: avatarDe(p.id) }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [conversa.participantes, meuId, avatarDe],
  );

  const [mensagens, setMensagens] = useState<MensagemUI[] | null>(null);
  const [temMais, setTemMais] = useState(false);
  const [carregandoAntigas, setCarregandoAntigas] = useState(false);
  /** O que está no campo, já como texto com marcas (o editor mostra formatado). */
  const [texto, setTexto] = useState('');
  const textoAtual = useRef('');
  textoAtual.current = texto;
  const [editando, setEditando] = useState<MensagemUI | null>(null);
  /** A mensagem que está sendo respondida (aparece citada em cima do campo). */
  const [respondendo, setRespondendo] = useState<MensagemUI | null>(null);
  /**
   * Seleção para encaminhar: "Encaminhar" numa mensagem liga o modo de seleção
   * com ela marcada; dá para marcar outras e encaminhar todas de uma vez.
   */
  const [selecao, setSelecao] = useState<string[] | null>(null);
  const [escolhendoDestino, setEscolhendoDestino] = useState(false);
  const sairDaSelecao = useCallback(() => { setSelecao(null); setEscolhendoDestino(false); }, []);
  function marcarParaEncaminhar(id: string) {
    setSelecao((s) => {
      if (!s) return [id];
      if (s.includes(id)) return s.filter((x) => x !== id);
      if (s.length >= MAXIMO_MENSAGENS_ENCAMINHAR) {
        notificar(`Dá para encaminhar no máximo ${MAXIMO_MENSAGENS_ENCAMINHAR} mensagens de uma vez.`, 'info');
        return s;
      }
      return [...s, id];
    });
  }
  /* Esc sai da seleção. */
  useEffect(() => {
    if (!selecao || escolhendoDestino) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') sairDaSelecao(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [selecao, escolhendoDestino, sairDaSelecao]);
  const respostaAtual = useRef<MensagemUI | null>(null);
  respostaAtual.current = respondendo;
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [detalhes, setDetalhes] = useState(false);
  const [novasAbaixo, setNovasAbaixo] = useState(false);
  /** Arquivos escolhidos, esperando o Enviar (o texto digitado vai de legenda). */
  const [anexos, setAnexos] = useState<{ id: string; arquivo: File }[]>([]);
  const [arrastando, setArrastando] = useState(false);
  const [emojis, setEmojis] = useState(false);
  const fecharEmojis = useCallback(() => setEmojis(false), []);
  const [buscandoGif, setBuscandoGif] = useState(false);
  const fecharGifs = useCallback(() => setBuscandoGif(false), []);
  /** A barra de formatação (negrito, itálico, listas…) aparece em cima do campo. */
  const [formatos, setFormatos] = useState(false);
  /** A paleta de cores do texto, aberta pelo botão "A" da barra de formatação. */
  const [paleta, setPaleta] = useState(false);
  const seletor = useRef<HTMLInputElement>(null);

  const rolagem = useRef<HTMLDivElement>(null);
  const campo = useRef<EditorHandle>(null);
  /** Formatos ligados onde está o cursor (acende os botões da barra). */
  const [ligados, setLigados] = useState<EstadoFormato>({});
  /** Como manter a rolagem depois de mudar a lista: ir ao fim, preservar a posição, ou nada. */
  const ajuste = useRef<{ tipo: 'fim' } | { tipo: 'manter'; altura: number; topo: number } | null>({ tipo: 'fim' });
  const ultimaSinc = useRef<string | null>(null);
  const lista = useRef<MensagemUI[] | null>(null);
  lista.current = mensagens;

  const pertoDoFim = () => {
    const el = rolagem.current;
    return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 140;
  };

  /** Junta mensagens novas ou alteradas à lista, sem repetir. */
  const juntar = useCallback((chegadas: MensagemUI[]) => {
    if (chegadas.length === 0) return;
    const fim = pertoDoFim();
    setMensagens((atuais) => {
      let base = atuais ?? [];
      for (const m of chegadas) {
        // A minha mensagem que chegou pelo tempo real antes da resposta do envio.
        const pendente = m.autorId === meuId && base.find((x) => (
          x.pendente && x.texto === m.texto && (x.arquivo?.nome ?? null) === (m.arquivo?.nome ?? null)
        ));
        if (pendente) base = base.filter((x) => x !== pendente);
        const i = base.findIndex((x) => x.id === m.id);
        base = i >= 0 ? base.map((x, j) => (j === i ? m : x)) : [...base, m];
      }
      return [...base].sort((a, b) => a.criadaEm.localeCompare(b.criadaEm));
    });
    const novas = chegadas.filter((m) => !lista.current?.some((x) => x.id === m.id));
    const novaDeOutro = novas.some((m) => m.autorId !== meuId);
    // Só mudou o que já estava na tela (edição, reação): fica onde está.
    if (novas.length === 0) { /* nada a rolar */ } else if (fim || !novaDeOutro) ajuste.current = { tipo: 'fim' };
    else setNovasAbaixo(true);
    // Chegou de outra pessoa com a conversa à vista: já foi lida, mesmo antes de a lista saber.
    if (novaDeOutro && visivelAgora.current && document.visibilityState === 'visible') marcarLida(conversa.id, true);
  }, [meuId, marcarLida, conversa.id]);

  /* Abre a conversa: últimas mensagens. */
  useEffect(() => {
    let vivo = true;
    (async () => {
      const res = await fetch(`/api/chat/conversas/${conversa.id}/mensagens`).catch(() => null);
      const dados = await res?.json().catch(() => null);
      if (!vivo) return;
      if (!res?.ok || !dados) { notificar(dados?.erro ?? 'Não foi possível abrir a conversa.', 'erro'); setMensagens([]); return; }
      ajuste.current = { tipo: 'fim' };
      setMensagens(dados.mensagens);
      setTemMais(dados.temMais);
      ultimaSinc.current = new Date().toISOString();
      if (visivelAgora.current) {
        chat.marcarLida(conversa.id);
        campo.current?.focar();
      }
    })();
    return () => { vivo = false; };
    // Só ao trocar de conversa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversa.id]);

  /** Busca o que mudou desde a última conferência. */
  const sincronizar = useCallback(async () => {
    const desde = ultimaSinc.current;
    if (!desde) return;
    // Uma folga de segundos cobre relógios diferentes entre navegador e servidor.
    const ref = new Date(new Date(desde).getTime() - 5000).toISOString();
    const inicio = new Date().toISOString();
    const res = await fetch(`/api/chat/conversas/${conversa.id}/mensagens?depois=${encodeURIComponent(ref)}`).catch(() => null);
    if (!res?.ok) return;
    const dados = await res.json().catch(() => null);
    if (!dados?.mensagens) return;
    ultimaSinc.current = inicio;
    // Só o que é novo ou mudou de fato: a folga de segundos traz repetidas.
    const atuais = new Map((lista.current ?? []).map((m) => [m.id, m]));
    juntar((dados.mensagens as MensagemUI[]).filter((m) => {
      const velha = atuais.get(m.id);
      return !velha || velha.editadaEm !== m.editadaEm || velha.apagada !== m.apagada
        || JSON.stringify(velha.reacoes ?? []) !== JSON.stringify(m.reacoes ?? []);
    }));
  }, [conversa.id, juntar]);

  /* Avisos do provedor: mensagem nova/alterada ou "confira de novo". */
  useEffect(() => ouvir((a: AvisoChat) => {
    if (a.tipo === 'sincronizar') { void sincronizar(); return; }
    if (a.conversaId !== conversa.id) return;
    if (a.mensagem) juntar([a.mensagem]);
    else void sincronizar();
  }), [ouvir, conversa.id, juntar, sincronizar]);

  /* Sem tempo real: a conversa aberta confere sozinha de tempos em tempos. */
  useEffect(() => {
    if (chat.tempoReal) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void sincronizar();
    }, INTERVALO_CONVERSA_MS);
    return () => clearInterval(t);
  }, [chat.tempoReal, sincronizar]);

  /* Chegou mensagem enquanto ela estava aberta: continua lida. */
  useEffect(() => {
    if (visivel && conversa.naoLidas > 0 && mensagens && document.visibilityState === 'visible') marcarLida(conversa.id);
  }, [visivel, conversa.naoLidas, conversa.id, mensagens, marcarLida]);

  /* Janela restaurada: volta para o fim da conversa e o cursor vai para o campo. */
  const jaVisivel = useRef(visivel);
  useEffect(() => {
    if (visivel && !jaVisivel.current) {
      requestAnimationFrame(() => {
        const el = rolagem.current;
        if (el) el.scrollTop = el.scrollHeight;
        campo.current?.focar();
      });
    }
    jaVisivel.current = visivel;
  }, [visivel]);

  /* Rolagem depois de cada mudança na lista. */
  useLayoutEffect(() => {
    const el = rolagem.current;
    const a = ajuste.current;
    if (!el || !a) return;
    if (a.tipo === 'fim') el.scrollTop = el.scrollHeight;
    else el.scrollTop = el.scrollHeight - a.altura + a.topo;
    ajuste.current = null;
  }, [mensagens]);

  async function carregarAntigas() {
    const primeira = mensagens?.find((m) => !m.pendente);
    if (!primeira || carregandoAntigas) return;
    setCarregandoAntigas(true);
    const res = await fetch(`/api/chat/conversas/${conversa.id}/mensagens?antes=${encodeURIComponent(primeira.criadaEm)}`).catch(() => null);
    const dados = await res?.json().catch(() => null);
    setCarregandoAntigas(false);
    if (!res?.ok || !dados) return;
    const el = rolagem.current;
    ajuste.current = { tipo: 'manter', altura: el?.scrollHeight ?? 0, topo: el?.scrollTop ?? 0 };
    setMensagens((atuais) => {
      const ids = new Set((atuais ?? []).map((m) => m.id));
      return [...dados.mensagens.filter((m: MensagemUI) => !ids.has(m.id)), ...(atuais ?? [])];
    });
    setTemMais(dados.temMais);
  }

  async function enviar() {
    const limpo = texto.trim();
    if (bloqueada) return;
    if (!limpo && anexos.length === 0 && !editando?.arquivo) return;
    if (limpo.length > TAMANHO_MAXIMO_MENSAGEM) {
      notificar(`A mensagem pode ter no máximo ${TAMANHO_MAXIMO_MENSAGEM} caracteres.`, 'erro');
      return;
    }
    if (editando) { await salvarEdicao(limpo); return; }
    const resposta = respondendo;
    setRespondendo(null);
    if (anexos.length > 0) {
      const lista = anexos.map(({ arquivo }) => ({
        arquivo, nome: arquivo.name || 'arquivo', tipo: arquivo.type || 'application/octet-stream', duracao: null,
      }));
      setAnexos([]);
      campo.current?.limpar();
      await enviarArquivos(lista, limpo, resposta);
      return;
    }

    const temporaria: MensagemUI = {
      id: `tmp-${Date.now()}-${Math.random()}`,
      conversaId: conversa.id,
      autorId: meuId,
      autorNome: null,
      texto: limpo,
      tipo: 'TEXTO',
      criadaEm: new Date().toISOString(),
      editadaEm: null,
      apagada: false,
      arquivo: null,
      resposta: resposta ? citacaoDe(resposta) : null,
      pendente: true,
    };
    campo.current?.limpar();
    ajuste.current = { tipo: 'fim' };
    setMensagens((m) => [...(m ?? []), temporaria]);

    const res = await fetch(`/api/chat/conversas/${conversa.id}/mensagens`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ texto: limpo, respostaAId: resposta?.id ?? null }),
    }).catch(() => null);
    const dados = await res?.json().catch(() => null);
    if (!res?.ok || !dados) {
      setMensagens((m) => (m ?? []).filter((x) => x.id !== temporaria.id));
      if (!textoAtual.current) campo.current?.definir(limpo);
      if (resposta) setRespondendo((r) => r ?? resposta);
      notificar(dados?.erro ?? 'A mensagem não foi enviada. Confira a conexão e tente de novo.', 'erro');
      return;
    }
    setMensagens((m) => {
      const sem = (m ?? []).filter((x) => x.id !== temporaria.id && x.id !== dados.id);
      return [...sem, dados].sort((a, b) => a.criadaEm.localeCompare(b.criadaEm));
    });
    chat.registrarEnviada(dados);
  }

  /**
   * Cada arquivo vira uma mensagem: aparece na hora com o progresso, sobe
   * direto ao R2 e só então é registrado. A legenda vai no primeiro.
   */
  async function enviarArquivos(lista: ArquivoParaEnviar[], legenda: string, resposta: MensagemUI | null = null) {
    const grande = lista.find((a) => a.arquivo.size > TAMANHO_MAXIMO);
    if (grande) { notificar(`"${grande.nome}" passa de ${TAMANHO_MAXIMO_TEXTO}. Envie um arquivo menor.`, 'erro'); return; }
    const vazio = lista.find((a) => a.arquivo.size === 0);
    if (vazio) { notificar(`"${vazio.nome}" está vazio.`, 'erro'); return; }

    const agora = Date.now();
    const temporarias: MensagemUI[] = lista.map((a, i) => ({
      id: `tmp-${agora}-${i}-${Math.random()}`,
      conversaId: conversa.id,
      autorId: meuId,
      autorNome: null,
      texto: i === 0 ? legenda : '',
      resposta: i === 0 && resposta ? citacaoDe(resposta) : null,
      tipo: 'TEXTO',
      criadaEm: new Date(agora + i).toISOString(),
      editadaEm: null,
      apagada: false,
      arquivo: { nome: a.nome, tipo: a.tipo, tamanho: a.arquivo.size, duracao: a.duracao },
      pendente: true,
      progresso: 0,
      local: a.tipo.startsWith('image/') ? URL.createObjectURL(a.arquivo) : undefined,
    }));
    ajuste.current = { tipo: 'fim' };
    setMensagens((m) => [...(m ?? []), ...temporarias]);
    const tirar = (id: string) => setMensagens((m) => (m ?? []).filter((x) => x.id !== id));
    const soltar = (t: MensagemUI) => { if (t.local) URL.revokeObjectURL(t.local); };

    let links: { chave: string; url: string }[];
    try {
      links = await pedirLinks(conversa.id, lista);
    } catch (e) {
      temporarias.forEach((t) => { tirar(t.id); soltar(t); });
      if (legenda && !textoAtual.current) campo.current?.definir(legenda);
      notificar((e as Error).message, 'erro');
      return;
    }

    for (let i = 0; i < lista.length; i++) {
      const a = lista[i];
      const t = temporarias[i];
      try {
        await subirAoR2(links[i].url, a.arquivo, (p) => {
          setMensagens((m) => (m ?? []).map((x) => (x.id === t.id ? { ...x, progresso: p } : x)));
        });
        const res = await fetch(`/api/chat/conversas/${conversa.id}/mensagens`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            texto: t.texto,
            respostaAId: i === 0 ? resposta?.id ?? null : null,
            arquivo: { chave: links[i].chave, nome: a.nome, tipo: a.tipo, duracao: a.duracao },
          }),
        }).catch(() => null);
        const dados = await res?.json().catch(() => null);
        if (!res?.ok || !dados) throw new Error(dados?.erro ?? 'Confira a conexão e tente de novo.');
        setMensagens((m) => {
          const sem = (m ?? []).filter((x) => x.id !== t.id && x.id !== dados.id);
          return [...sem, dados].sort((x, y) => x.criadaEm.localeCompare(y.criadaEm));
        });
        chat.registrarEnviada(dados);
      } catch (e) {
        tirar(t.id);
        const oque = a.duracao !== null ? 'O áudio' : `"${a.nome}"`;
        notificar(`${oque} não foi enviado. ${(e as Error).message === 'sem conexão' || (e as Error).message === 'envio recusado'
          ? 'Confira a conexão e tente de novo.' : (e as Error).message}`, 'erro');
      } finally {
        soltar(t);
      }
    }
  }

  function adicionarAnexos(arquivos: File[]) {
    if (arquivos.length === 0 || bloqueada || editando) return;
    const grande = arquivos.find((f) => f.size > TAMANHO_MAXIMO);
    if (grande) notificar(`"${grande.name}" passa de ${TAMANHO_MAXIMO_TEXTO} e ficou de fora.`, 'erro');
    const aceitos = arquivos.filter((f) => f.size > 0 && f.size <= TAMANHO_MAXIMO);
    setAnexos((atuais) => {
      const juntos = [...atuais, ...aceitos.map((arquivo) => ({ id: `${Date.now()}-${Math.random()}`, arquivo }))];
      if (juntos.length > MAXIMO_ARQUIVOS_POR_ENVIO) {
        notificar(`Dá para enviar até ${MAXIMO_ARQUIVOS_POR_ENVIO} arquivos de cada vez.`, 'erro');
      }
      return juntos.slice(0, MAXIMO_ARQUIVOS_POR_ENVIO);
    });
    campo.current?.focar();
  }

  const avisarErro = useCallback((msg: string) => notificar(msg, 'erro'), [notificar]);
  const gravador = useGravador((a) => {
    const resposta = respostaAtual.current;
    setRespondendo(null);
    void enviarArquivos([a], '', resposta);
  }, avisarErro);

  /** Põe o emoji onde está o cursor (ou no fim) e devolve o foco ao campo. */
  function inserirEmoji(emoji: string) {
    if (texto.length + emoji.length > TAMANHO_MAXIMO_MENSAGEM) return;
    campo.current?.inserirTexto(emoji);
  }

  /**
   * Link: com texto selecionado, ele vira o link; sem seleção, entra o próprio
   * endereço. Com o cursor num link, o botão desfaz o link.
   */
  async function inserirLink() {
    const editor = campo.current;
    if (!editor) return;
    if (editor.dentroDeLink()) { editor.desfazerLink(); return; }
    const sel = editor.selecionado().trim();
    editor.guardarSelecao();
    const endereco = await pedirTexto({
      titulo: 'Inserir link',
      mensagem: sel ? `"${sel.length > 40 ? `${sel.slice(0, 40)}…` : sel}" vai virar um link.` : 'O endereço aparece clicável na mensagem.',
      rotulo: 'Endereço',
      placeholder: 'https://…',
      confirmar: 'Inserir',
      validar: (v) => (/^(https?:\/\/|www\.)\S+\.\S+/i.test(v.trim()) ? null : 'Informe um endereço completo, como https://exemplo.com.br'),
    });
    if (!endereco) { editor.focar(); return; }
    let url = endereco.trim();
    if (url.toLowerCase().startsWith('www.')) url = `https://${url}`;
    editor.linkar(url);
  }
  /** Atalhos de formatação no campo (Ctrl ou ⌘). */
  function atalhoDeFormato(e: React.KeyboardEvent<HTMLDivElement>): boolean {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
    const k = e.key.toLowerCase();
    const f = campo.current;
    if (k === 'b' && !e.shiftKey) f?.formatar('negrito');
    else if (k === 'i' && !e.shiftKey) f?.formatar('italico');
    else if (k === 'x' && e.shiftKey) f?.formatar('tachado');
    else if (k === 'e' && !e.shiftKey) f?.formatar('codigo');
    else if (k === 'k' && !e.shiftKey) void inserirLink();
    else if (k === 'u' && !e.shiftKey) { /* sublinhado não existe no chat */ }
    else return false;
    e.preventDefault();
    return true;
  }

  /** Manda um GIF escolhido na busca: aparece na hora e o servidor confirma. */
  async function enviarGif(g: GifChat) {
    setBuscandoGif(false);
    const resposta = respondendo;
    setRespondendo(null);
    const temporaria: MensagemUI = {
      id: `tmp-${Date.now()}-${Math.random()}`,
      conversaId: conversa.id,
      autorId: meuId,
      autorNome: null,
      texto: '',
      tipo: 'TEXTO',
      criadaEm: new Date().toISOString(),
      editadaEm: null,
      apagada: false,
      arquivo: null,
      gif: g,
      resposta: resposta ? citacaoDe(resposta) : null,
      pendente: true,
    };
    ajuste.current = { tipo: 'fim' };
    setMensagens((m) => [...(m ?? []), temporaria]);
    const res = await fetch(`/api/chat/conversas/${conversa.id}/mensagens`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ gif: g, respostaAId: resposta?.id ?? null }),
    }).catch(() => null);
    const dados = await res?.json().catch(() => null);
    if (!res?.ok || !dados) {
      setMensagens((m) => (m ?? []).filter((x) => x.id !== temporaria.id));
      notificar(dados?.erro ?? 'O GIF não foi enviado. Confira a conexão e tente de novo.', 'erro');
      return;
    }
    setMensagens((m) => {
      const sem = (m ?? []).filter((x) => x.id !== temporaria.id && x.id !== dados.id);
      return [...sem, dados].sort((x, y) => x.criadaEm.localeCompare(y.criadaEm));
    });
    chat.registrarEnviada(dados);
  }

  /* Imagem que termina de carregar perto do fim: continua mostrando o fim. */
  const aoCarregarImagem = useCallback((img: HTMLElement) => {
    const el = rolagem.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight - img.offsetHeight < 140) el.scrollTop = el.scrollHeight;
  }, []);

  async function salvarEdicao(novo: string) {
    const alvo = editando!;
    if (novo === alvo.texto) { cancelarEdicao(); return; }
    const res = await fetch(`/api/chat/mensagens/${alvo.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ texto: novo }),
    }).catch(() => null);
    const dados = await res?.json().catch(() => null);
    if (!res?.ok || !dados) { notificar(dados?.erro ?? 'Não foi possível editar.', 'erro'); return; }
    setMensagens((m) => (m ?? []).map((x) => (x.id === dados.id ? dados : x)));
    chat.registrarEnviada(dados);
    cancelarEdicao();
  }

  /** Põe, troca ou tira a minha reação; aparece na hora e o servidor confirma. */
  async function reagir(m: MensagemUI, emoji: string) {
    setSelecionada(null);
    const novo = minhaReacao(m.reacoes, meuId) === emoji ? null : emoji;
    const eu = { id: meuId, nome: chat.pessoas.find((p) => p.id === meuId)?.nome ?? 'Você' };
    const trocar = (reacoes: ReacaoUI[] | undefined) =>
      setMensagens((l) => (l ?? []).map((x) => (x.id === m.id ? { ...x, reacoes } : x)));
    trocar(trocarReacao(m.reacoes, eu, novo));
    const res = await fetch(`/api/chat/mensagens/${m.id}/reacao`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ emoji: novo }),
    }).catch(() => null);
    const dados = await res?.json().catch(() => null);
    if (!res?.ok || !dados) {
      trocar(m.reacoes);
      notificar(dados?.erro ?? 'Não foi possível reagir.', 'erro');
      return;
    }
    setMensagens((l) => (l ?? []).map((x) => (x.id === dados.id ? dados : x)));
  }

  function comecarResposta(m: MensagemUI) {
    if (editando) cancelarEdicao();
    setRespondendo(m);
    setSelecionada(null);
  }

  /* Escolheu responder: o cursor já vai para o campo. */
  useEffect(() => {
    if (respondendo) campo.current?.focar();
  }, [respondendo]);

  async function encaminhar(conversas: string[], pessoas: string[]): Promise<boolean> {
    if (!selecao || selecao.length === 0) return true;
    const res = await fetch('/api/chat/encaminhar', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mensagens: selecao, conversas, pessoas }),
    }).catch(() => null);
    const dados = await res?.json().catch(() => null);
    if (!res?.ok || !dados?.enviadas) {
      notificar(dados?.erro ?? 'Não foi possível encaminhar. Confira a conexão e tente de novo.', 'erro');
      return false;
    }
    const enviadas = dados.enviadas as { conversaId: string; mensagem: MensagemUI }[];
    const conhecidas = new Set((chat.conversas ?? []).map((c) => c.id));
    const aqui = enviadas.filter((e) => e.conversaId === conversa.id).map((e) => e.mensagem);
    if (aqui.length > 0) juntar(aqui);
    for (const e of enviadas) chat.registrarEnviada(e.mensagem);
    // Conversa direta nova (com quem ainda não tinha conversa): aparece na lista.
    if (enviadas.some((e) => !conhecidas.has(e.conversaId))) void chat.recarregar();
    const destinos = new Set(enviadas.map((e) => e.conversaId)).size;
    const qtas = selecao.length;
    const problemas = dados.falharam + dados.mensagensQueFalharam;
    notificar(
      `${qtas === 1 ? 'Mensagem encaminhada' : `${qtas} mensagens encaminhadas`} para ${destinos} ${destinos === 1 ? 'conversa' : 'conversas'}.`
        + (dados.falharam > 0 ? ` ${dados.falharam} não ${dados.falharam === 1 ? 'pôde' : 'puderam'} receber.` : '')
        + (dados.mensagensQueFalharam > 0 ? ' Algumas mensagens não foram.' : ''),
      problemas > 0 ? 'info' : 'ok',
    );
    sairDaSelecao();
    return true;
  }

  /**
   * Chamada de vídeo: cria uma sala no Google Meet com a conta Google de quem
   * clicou, manda o cartão "Entrar" na conversa e abre o Meet numa aba nova.
   */
  const [criandoChamada, setCriandoChamada] = useState(false);
  async function iniciarChamada() {
    if (!meetConfigurado) { notificar('O login com o Google ainda não foi configurado no Radar.', 'erro'); return; }
    // Caminho normal: uma aba nova faz tudo sozinha (autoriza sem janela, cria a
    // sala, manda o convite aqui e entra no Meet) — ver app/chamada/nova.
    const nova = window.open(`/chamada/nova?conversa=${encodeURIComponent(conversa.id)}`, '_blank');
    if (nova) return;
    // Navegador bloqueou a aba: cria por aqui (janela do Google) e o convite fica no cartão "Entrar".
    setCriandoChamada(true);
    let url: string;
    try {
      url = await criarSalaDoMeet();
    } catch (e) {
      notificar((e as Error).message, 'erro');
      setCriandoChamada(false);
      return;
    }
    const res = await fetch(`/api/chat/conversas/${conversa.id}/mensagens`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chamada: { url } }),
    }).catch(() => null);
    const dados = await res?.json().catch(() => null);
    setCriandoChamada(false);
    if (!res?.ok || !dados) {
      notificar(dados?.erro ?? 'A chamada foi criada, mas o aviso não chegou à conversa. Mande o link manualmente.', 'erro');
      return;
    }
    ajuste.current = { tipo: 'fim' };
    juntar([dados]);
    chat.registrarEnviada(dados);
    notificar('Chamada criada. Clique em "Entrar" no cartão para abrir o Meet.', 'ok');
  }

  /** Apaga a conversa só para mim: some da lista e o histórico até agora não volta. */
  async function apagarConversa() {
    const ok = await confirmar({
      titulo: 'Apagar esta conversa?',
      mensagem: grupo
        ? 'As mensagens somem só para você; os outros membros continuam vendo tudo e você segue no grupo.'
        : `As mensagens somem só para você; ${titulo.split(' ')[0]} continua vendo tudo.`,
      detalhes: ['Se chegar mensagem nova, a conversa volta para a lista — só com o que vier depois.'],
      confirmar: 'Apagar conversa',
      tom: 'perigo',
    });
    if (!ok) return;
    const res = await fetch(`/api/chat/conversas/${conversa.id}/limpar`, { method: 'POST' }).catch(() => null);
    if (!res?.ok) {
      const dados = await res?.json().catch(() => null);
      notificar(dados?.erro ?? 'Não foi possível apagar a conversa.', 'erro');
      return;
    }
    chat.tirarConversa(conversa.id);
    notificar('Conversa apagada.', 'ok');
  }

  /** Leva até a mensagem citada e a destaca por um instante. */
  function irParaMensagem(id: string) {
    const el = rolagem.current?.querySelector<HTMLElement>(`[data-msg="${CSS.escape(id)}"]`);
    if (!el) {
      notificar('A mensagem original é mais antiga: role a conversa para cima para carregá-la.', 'info');
      return;
    }
    el.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    el.classList.remove('destacada');
    void el.offsetWidth;
    el.classList.add('destacada');
    setTimeout(() => el.classList.remove('destacada'), 1800);
  }

  function comecarEdicao(m: MensagemUI) {
    setRespondendo(null);
    setEditando(m);
    setSelecionada(null);
    setTimeout(() => campo.current?.definir(m.texto), 0);
  }

  function cancelarEdicao() {
    setEditando(null);
    campo.current?.limpar();
  }

  async function apagar(m: MensagemUI) {
    setSelecionada(null);
    const ok = await confirmar({
      titulo: 'Apagar mensagem?',
      mensagem: 'Ela some para todos na conversa e fica o aviso "mensagem apagada".',
      confirmar: 'Apagar',
      tom: 'perigo',
    });
    if (!ok) return;
    const res = await fetch(`/api/chat/mensagens/${m.id}`, { method: 'DELETE' }).catch(() => null);
    const dados = await res?.json().catch(() => null);
    if (!res?.ok || !dados) { notificar(dados?.erro ?? 'Não foi possível apagar.', 'erro'); return; }
    setMensagens((lista) => (lista ?? []).map((x) => (x.id === dados.id ? dados : x)));
    chat.registrarEnviada(dados);
  }

  const blocos = useMemo(() => agrupar(mensagens ?? []), [mensagens]);
  /** As imagens da conversa, na ordem: o visualizador passa de uma para outra. */
  const [imagemAberta, setImagemAberta] = useState<string | null>(null);
  const imagens = useMemo(
    () => (mensagens ?? []).filter((x) => x.arquivo && ehImagem(x.arquivo) && !x.pendente && !x.apagada),
    [mensagens],
  );
  const titulo = tituloDaConversa(conversa, meuId);
  const podeMandar = Boolean(texto.trim()) || anexos.length > 0 || Boolean(editando?.arquivo);

  return (
    <div
      className="chat-conversa"
      onDragOver={(e) => {
        if (bloqueada || editando || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setArrastando(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastando(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setArrastando(false);
        adicionarAnexos(Array.from(e.dataTransfer.files));
      }}
    >
      {arrastando && <div className="chat-soltar"><IconeClipe size={26} /> Solte para anexar à conversa</div>}
      <header className="chat-conversa-topo">
        <button className="btn-icone chat-voltar" onClick={() => chat.setAberta(null)} aria-label="Voltar para as conversas">
          <IconeEsquerda size={20} />
        </button>
        <FotoConversa conversa={conversa} />
        <div className="chat-conversa-nome">
          <div className="chat-conversa-titulo" title={titulo}>{titulo}</div>
          <div className="chat-conversa-sub">
            {grupo
              ? conversa.participantes.map((p) => (p.id === meuId ? 'você' : p.nome.split(' ')[0])).join(', ')
              : bloqueada || !outra ? 'Conta desativada no Radar' : (
                <span className="chat-conversa-status">
                  <PontoStatus status={chat.statusDe(outra.id)} />
                  {nomeDoStatus(chat.statusDe(outra.id))}
                </span>
              )}
          </div>
        </div>
        {grupo && (
          <button className="btn btn-secundario btn-pequeno chat-detalhes" onClick={() => setDetalhes(true)} title="Detalhes do grupo">
            <IconeEquipe size={15} /> <span>Detalhes</span>
          </button>
        )}
        {!bloqueada && (
          <button
            className="btn-icone chat-chamada-botao"
            onClick={(e) => { e.stopPropagation(); void iniciarChamada(); }}
            disabled={criandoChamada}
            aria-label="Iniciar chamada de vídeo"
            title="Iniciar chamada de vídeo (Google Meet)"
          >
            {criandoChamada ? <span className="chat-chamada-girando" aria-hidden /> : <IconeVideo size={18} />}
          </button>
        )}
        <span className="chat-mais-opcoes" onClick={(e) => e.stopPropagation()}>
          <MenuAcoes
            rotulo="Mais opções da conversa"
            acoes={[
              { rotulo: 'Selecionar mensagens', aoEscolher: () => { cancelarEdicao(); setRespondendo(null); setSelecao([]); } },
              // Apagar conversa é só para administradores (a regra vale também no servidor).
              ...(chat.podeApagarConversas
                ? [{ rotulo: 'Apagar conversa', perigo: true, separar: true, aoEscolher: () => void apagarConversa() }]
                : []),
            ]}
          />
        </span>
        {controles}
      </header>

      <div
        className="chat-mensagens"
        ref={rolagem}
        onScroll={() => { if (novasAbaixo && pertoDoFim()) setNovasAbaixo(false); }}
        onClick={() => setSelecionada(null)}
      >
        {temMais && (
          <div className="chat-antigas">
            <button className="btn btn-plano btn-pequeno" onClick={() => void carregarAntigas()} disabled={carregandoAntigas}>
              {carregandoAntigas ? 'Carregando…' : 'Carregar mensagens anteriores'}
            </button>
          </div>
        )}
        {mensagens === null ? (
          <div className="vazio"><p className="vazio-texto">Carregando…</p></div>
        ) : mensagens.length === 0 ? (
          <div className="vazio">
            <p className="vazio-texto">{grupo ? 'Nenhuma mensagem no grupo ainda.' : `Diga um oi para ${titulo.split(' ')[0]}.`}</p>
          </div>
        ) : blocos.map((b) => (
          <Fragment key={b.chave}>
            {b.dia && <div className="chat-dia"><span>{b.dia}</span></div>}
            {b.mensagem.tipo === 'SISTEMA' ? (
              <div className="chat-sistema"><span>{b.mensagem.texto}</span></div>
            ) : (
              <Balao
                m={b.mensagem}
                minha={b.mensagem.autorId === meuId}
                grupo={grupo}
                continua={b.continua}
                selecionada={selecionada === b.mensagem.id}
                avatar={b.mensagem.autorId ? chat.avatarDe(b.mensagem.autorId) : null}
                aoCarregarImagem={aoCarregarImagem}
                aoSelecionar={() => setSelecionada((s) => (s === b.mensagem.id ? null : b.mensagem.id))}
                aoEditar={() => comecarEdicao(b.mensagem)}
                aoApagar={() => void apagar(b.mensagem)}
                meuId={meuId}
                avatarDe={chat.avatarDe}
                aoReagir={(emoji) => void reagir(b.mensagem, emoji)}
                aoAbrirImagem={() => setImagemAberta(b.mensagem.id)}
                aoResponder={() => comecarResposta(b.mensagem)}
                aoEncaminhar={() => { setSelecionada(null); cancelarEdicao(); setRespondendo(null); setSelecao([b.mensagem.id]); }}
                modoSelecao={selecao !== null}
                marcada={selecao?.includes(b.mensagem.id) ?? false}
                aoMarcar={() => marcarParaEncaminhar(b.mensagem.id)}
                aoIrPara={irParaMensagem}
              />
            )}
          </Fragment>
        ))}
      </div>

      {novasAbaixo && (
        <button
          className="chat-novas"
          onClick={() => {
            const el = rolagem.current;
            if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
            setNovasAbaixo(false);
          }}
        >
          Novas mensagens ↓
        </button>
      )}

      {selecao ? (
        <div className="chat-selecao-barra">
          <button className="btn-icone" onClick={sairDaSelecao} aria-label="Cancelar seleção" title="Cancelar (Esc)">
            <IconeX size={17} />
          </button>
          <span className="chat-selecao-conta" aria-live="polite">
            {selecao.length === 0 ? 'Toque nas mensagens para escolher'
              : `${selecao.length} ${selecao.length === 1 ? 'selecionada' : 'selecionadas'}`}
          </span>
          <button
            className="btn btn-primario btn-pequeno"
            onClick={() => setEscolhendoDestino(true)}
            disabled={selecao.length === 0}
          >
            <IconeEncaminhar size={15} /> Encaminhar
          </button>
        </div>
      ) : bloqueada ? (
        <div className="chat-bloqueada">Esta pessoa não está mais ativa no Radar. Não dá para mandar novas mensagens.</div>
      ) : (
        <div className="chat-escrever">
          {editando && (
            <div className="chat-editando">
              <IconeLapis size={14} />
              <span>Editando mensagem</span>
              <button className="btn-icone" onClick={cancelarEdicao} aria-label="Cancelar edição">
                <IconeX size={15} />
              </button>
            </div>
          )}
          {respondendo && !editando && (
            <div className="chat-respondendo">
              <IconeResponder size={16} />
              <div className="chat-respondendo-texto">
                <span className="chat-respondendo-quem">
                  Respondendo a {respondendo.autorId === meuId ? 'você mesmo' : respondendo.autorNome ?? 'Ex-membro'}
                </span>
                <span className="chat-respondendo-trecho">{citacaoDe(respondendo).trecho}</span>
              </div>
              <button className="btn-icone" onClick={() => setRespondendo(null)} aria-label="Cancelar resposta" title="Cancelar (Esc)">
                <IconeX size={15} />
              </button>
            </div>
          )}
          {anexos.length > 0 && (
            <ul className="chat-anexos">
              {anexos.map(({ id, arquivo }) => (
                <li key={id} className="chat-anexo">
                  <span className="chat-anexo-nome" title={arquivo.name}>{arquivo.name || 'arquivo'}</span>
                  <span className="chat-anexo-tam">{formatarTamanho(arquivo.size)}</span>
                  <button
                    className="btn-icone"
                    onClick={() => setAnexos((a) => a.filter((x) => x.id !== id))}
                    aria-label={`Tirar ${arquivo.name}`}
                  >
                    <IconeX size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {gravador.estado === 'gravando' ? (
            <div className="chat-escrever-linha chat-gravando">
              <button className="btn-icone chat-gravar-descartar" onClick={() => gravador.parar(false)} aria-label="Descartar áudio" title="Descartar">
                <IconeLixeira size={18} />
              </button>
              <div className="chat-gravando-info" role="status">
                <span className="chat-gravando-ponto" />
                Gravando · {duracaoTexto(gravador.segundos)}
              </div>
              <button className="btn btn-primario chat-enviar" onClick={() => gravador.parar(true)} aria-label="Enviar áudio" title="Enviar áudio">
                <IconeMandar size={18} />
              </button>
            </div>
          ) : (
            <div className="chat-caixa">
              {formatos && (
                <div
                  className="chat-formatos"
                  role="toolbar"
                  aria-label="Formatação"
                  // O clique nos botões não tira o cursor (nem a seleção) do campo.
                  onMouseDown={(e) => e.preventDefault()}
                >
                  <button type="button" className={`chat-formato${ligados.negrito ? ' ativo' : ''}`} aria-pressed={Boolean(ligados.negrito)} onClick={() => campo.current?.formatar('negrito')} title="Negrito (Ctrl+B)" aria-label="Negrito"><b>B</b></button>
                  <button type="button" className={`chat-formato${ligados.italico ? ' ativo' : ''}`} aria-pressed={Boolean(ligados.italico)} onClick={() => campo.current?.formatar('italico')} title="Itálico (Ctrl+I)" aria-label="Itálico"><i>I</i></button>
                  <button type="button" className={`chat-formato${ligados.tachado ? ' ativo' : ''}`} aria-pressed={Boolean(ligados.tachado)} onClick={() => campo.current?.formatar('tachado')} title="Tachado (Ctrl+Shift+X)" aria-label="Tachado"><s>S</s></button>
                  <span className="chat-formatos-divisa" aria-hidden />
                  <span className="chat-cor">
                    <button
                      type="button"
                      className={`chat-formato chat-formato-cor${paleta ? ' ativo' : ''}`}
                      onClick={() => setPaleta((v) => !v)}
                      title="Cor do texto"
                      aria-label="Cor do texto"
                      aria-expanded={paleta}
                    >
                      <span className="chat-formato-letra">A</span>
                    </button>
                    {paleta && (
                      <span className="chat-paleta" role="menu" aria-label="Cores do texto">
                        <button
                          type="button"
                          role="menuitem"
                          className="chat-paleta-cor chat-paleta-sem"
                          onClick={() => { campo.current?.colorir(null); setPaleta(false); }}
                          title="Cor normal"
                          aria-label="Cor normal"
                        />
                        {CORES_TEXTO.map((c) => (
                          <button
                            key={c.nome}
                            type="button"
                            role="menuitem"
                            className={`chat-paleta-cor fmt-amostra-${c.nome}`}
                            onClick={() => { campo.current?.colorir(c.nome); setPaleta(false); }}
                            title={c.rotulo}
                            aria-label={c.rotulo}
                          />
                        ))}
                      </span>
                    )}
                  </span>
                  <button type="button" className={`chat-formato chat-formato-link${ligados.link ? ' ativo' : ''}`} onClick={() => void inserirLink()} title={ligados.link ? 'Tirar o link' : 'Inserir link (Ctrl+K)'} aria-label={ligados.link ? 'Tirar o link' : 'Link'}>
                    <IconeLink size={15} /> <span>Link</span>
                  </button>
                  <button type="button" className={`chat-formato${ligados.codigo ? ' ativo' : ''}`} aria-pressed={Boolean(ligados.codigo)} onClick={() => campo.current?.formatar('codigo')} title="Código (Ctrl+E)" aria-label="Código"><span className="chat-formato-mono">{'</>'}</span></button>
                  <button type="button" className={`chat-formato${ligados.blocoCodigo ? ' ativo' : ''}`} aria-pressed={Boolean(ligados.blocoCodigo)} onClick={() => campo.current?.formatar('blocoCodigo')} title="Bloco de código" aria-label="Bloco de código"><span className="chat-formato-mono">{'{ }'}</span></button>
                  <span className="chat-formatos-divisa" aria-hidden />
                  <button type="button" className={`chat-formato${ligados.lista ? ' ativo' : ''}`} aria-pressed={Boolean(ligados.lista)} onClick={() => campo.current?.formatar('lista')} title="Lista" aria-label="Lista"><IconeListaPontos size={16} /></button>
                  <button type="button" className={`chat-formato${ligados.numerada ? ' ativo' : ''}`} aria-pressed={Boolean(ligados.numerada)} onClick={() => campo.current?.formatar('numerada')} title="Lista numerada" aria-label="Lista numerada"><IconeListaNumeros size={16} /></button>
                  <button type="button" className={`chat-formato${ligados.citacao ? ' ativo' : ''}`} aria-pressed={Boolean(ligados.citacao)} onClick={() => campo.current?.formatar('citacao')} title="Citação" aria-label="Citação"><IconeAspas size={16} /></button>
                </div>
              )}
              <EditorMensagem
                ref={campo}
                pessoas={mencionaveis}
                rotulo="Mensagem"
                placeholder={anexos.length > 0
                  ? 'Escreva uma legenda (opcional)'
                  : grupo ? `Mensagem para ${titulo}` : `Mensagem para ${titulo.split(' ')[0]}`}
                aoMudar={setTexto}
                aoEstado={setLigados}
                aoColarArquivos={(arquivos) => {
                  if (editando) return false;
                  adicionarAnexos(arquivos);
                  return true;
                }}
                aoTeclar={(e) => {
                  if (atalhoDeFormato(e)) return;
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void enviar();
                  }
                  if (e.key === 'Escape' && editando) { e.preventDefault(); cancelarEdicao(); }
                  else if (e.key === 'Escape' && respondendo) { e.preventDefault(); setRespondendo(null); }
                }}
              />
              <div className="chat-caixa-barra">
                {!editando && (
                  <>
                    <input
                      ref={seletor}
                      type="file"
                      multiple
                      hidden
                      onChange={(e) => { adicionarAnexos(Array.from(e.target.files ?? [])); e.target.value = ''; }}
                    />
                    <button
                      className="btn-icone chat-clipe"
                      onClick={() => seletor.current?.click()}
                      aria-label="Anexar arquivos"
                      title={`Anexar arquivos (até ${TAMANHO_MAXIMO_TEXTO} cada)`}
                    >
                      <IconeClipe size={19} />
                    </button>
                  </>
                )}
                <button
                  className={`btn-icone chat-emoji-botao${emojis ? ' ativo' : ''}`}
                  onClick={() => setEmojis((v) => !v)}
                  aria-label="Emojis"
                  aria-expanded={emojis}
                  title="Emojis"
                >
                  <IconeEmoji size={19} />
                </button>
                {emojis && <SeletorEmoji aoEscolher={inserirEmoji} aoFechar={fecharEmojis} aoIrParaBusca={() => campo.current?.guardarSelecao()} />}
                {!editando && (
                  <button
                    className={`btn-icone chat-gif-botao${buscandoGif ? ' ativo' : ''}`}
                    onClick={() => { setEmojis(false); setBuscandoGif((v) => !v); }}
                    aria-label="GIFs"
                    aria-expanded={buscandoGif}
                    title="GIFs"
                  >
                    <span className="chat-gif-rotulo">GIF</span>
                  </button>
                )}
                {buscandoGif && <SeletorGif aoEscolher={(g) => void enviarGif(g)} aoFechar={fecharGifs} />}
                <button
                  className={`btn-icone chat-formatar-botao${formatos ? ' ativo' : ''}`}
                  onClick={() => { setFormatos((v) => !v); setPaleta(false); requestAnimationFrame(() => campo.current?.focar()); }}
                  aria-label="Formatação do texto"
                  aria-pressed={formatos}
                  title="Formatação (negrito, itálico, listas, links…)"
                >
                  <span className="chat-formatar-rotulo">Aa</span>
                </button>
                <span className="chat-dica">Enter envia · Shift+Enter quebra a linha · arraste ou cole arquivos aqui</span>
                {podeMandar || editando ? (
                  <button
                    className="btn btn-primario chat-enviar"
                    onClick={() => void enviar()}
                    disabled={!podeMandar}
                    aria-label={editando ? 'Salvar edição' : 'Enviar'}
                  >
                    <IconeMandar size={18} />
                  </button>
                ) : (
                  <button
                    className="btn btn-secundario chat-enviar"
                    onClick={() => void gravador.iniciar()}
                    disabled={gravador.estado === 'pedindo'}
                    aria-label="Gravar áudio"
                    title="Gravar áudio"
                  >
                    <IconeMicrofone size={18} />
                  </button>
                )}
              </div>
            </div>
          )}
          {gravador.estado === 'gravando' && (
            <div className="chat-dica">Toque na seta para enviar o áudio ou na lixeira para descartar</div>
          )}
        </div>
      )}

      {escolhendoDestino && selecao && selecao.length > 0 && (
        <ModalEncaminhar
          mensagens={(mensagens ?? []).filter((x) => selecao.includes(x.id))}
          aoFechar={() => setEscolhendoDestino(false)}
          aoEncaminhar={encaminhar}
        />
      )}

      {imagemAberta && imagens.length > 0 && (
        <VisualizadorImagem imagens={imagens} inicial={imagemAberta} aoFechar={() => setImagemAberta(null)} />
      )}

      {detalhes && grupo && (
        <ModalGrupo conversa={conversa} notificar={notificar} aoFechar={() => setDetalhes(false)} />
      )}
    </div>
  );
}

function Balao({
  m, minha, grupo, continua, selecionada, avatar, meuId, avatarDe, aoSelecionar, aoEditar, aoApagar, aoReagir,
  aoCarregarImagem, aoAbrirImagem, aoResponder, aoEncaminhar, aoIrPara, modoSelecao, marcada, aoMarcar,
}: {
  m: MensagemUI;
  minha: boolean;
  grupo: boolean;
  continua: boolean;
  selecionada: boolean;
  avatar: string | null;
  meuId: string;
  avatarDe: (id: string) => string | null;
  aoSelecionar: () => void;
  aoEditar: () => void;
  aoApagar: () => void;
  aoReagir: (emoji: string) => void;
  aoCarregarImagem: (el: HTMLElement) => void;
  aoAbrirImagem: () => void;
  aoResponder: () => void;
  aoEncaminhar: () => void;
  aoIrPara: (id: string) => void;
  /** Escolhendo mensagens para encaminhar: clicar marca/desmarca, sem as outras ações. */
  modoSelecao: boolean;
  marcada: boolean;
  aoMarcar: () => void;
}) {
  const podeReagir = m.tipo === 'TEXTO' && !m.apagada && !m.pendente;
  const comAcoes = minha && !m.apagada && !m.pendente;
  const audio = m.arquivo !== null && ehAudioGravado(m.arquivo);
  const soImagem = m.arquivo !== null && ehImagem(m.arquivo) && !m.texto;
  const reacoes = m.apagada ? [] : (m.reacoes ?? []);
  const minhaAtual = minhaReacao(reacoes, meuId);
  // Mensagem de outra pessoa que me marcou com @: o balão ganha destaque.
  const mencionaMe = !minha && !m.apagada && Boolean(m.texto) && mencionados(m.texto).includes(meuId);
  /** O "+" aberto: o botão onde o seletor de emojis se prende. */
  const [maisReacoes, setMaisReacoes] = useState<HTMLElement | null>(null);
  const fecharMaisReacoes = useCallback(() => setMaisReacoes(null), []);
  return (
    <div
      className={`chat-msg${maisReacoes ? ' reagindo' : ''}${mencionaMe ? ' mencionou-me' : ''}${minha ? ' minha' : ''}${continua ? ' continua' : ''}${selecionada && !modoSelecao ? ' selecionada' : ''}${modoSelecao ? ' em-selecao' : ''}${marcada ? ' marcada' : ''}${modoSelecao && !podeReagir ? ' nao-marcavel' : ''}`}
      data-msg={m.id}
      onClickCapture={modoSelecao ? (e) => {
        // Na seleção, clicar em qualquer ponto da linha marca ou desmarca (e não abre imagem, link etc.).
        e.preventDefault();
        e.stopPropagation();
        if (podeReagir) aoMarcar();
      } : undefined}
      role={modoSelecao && podeReagir ? 'checkbox' : undefined}
      aria-checked={modoSelecao && podeReagir ? marcada : undefined}
    >
      {modoSelecao && <span className={`chat-marca${marcada ? ' marcada' : ''}`} aria-hidden="true" />}
      {grupo && !minha && (
        <span className="chat-msg-foto">
          {!continua && <Avatar nome={m.autorNome ?? '?'} avatar={avatar} tamanho="sm" />}
        </span>
      )}
      <div className="chat-balao-coluna">
        <div
          className={`chat-balao${m.apagada ? ' apagada' : ''}${m.pendente ? ' pendente' : ''}${m.arquivo ? ' com-arquivo' : ''}${soImagem ? ' so-imagem' : ''}`}
          onClick={(e) => { if (podeReagir) { e.stopPropagation(); aoSelecionar(); } }}
        >
          {grupo && !minha && !continua && <div className="chat-autor">{m.autorNome ?? 'Ex-membro'}</div>}
          {m.encaminhada && !m.apagada && (
            <div className="chat-encaminhada"><IconeEncaminhar size={13} /> Encaminhada</div>
          )}
          {m.resposta && !m.apagada && (
            <button
              type="button"
              className="chat-citacao"
              onClick={(e) => { e.stopPropagation(); aoIrPara(m.resposta!.id); }}
              title="Ir para a mensagem original"
            >
              <span className="chat-citacao-quem">
                {m.resposta.autorId === meuId ? 'Você' : m.resposta.autorNome ?? 'Ex-membro'}
              </span>
              <span className="chat-citacao-trecho">{m.resposta.apagada ? 'Mensagem apagada' : m.resposta.trecho}</span>
            </button>
          )}
          {m.apagada ? (
            <div className="chat-texto">Mensagem apagada</div>
          ) : (
            <>
              {m.arquivo && <ArquivoNaMensagem m={m} aoCarregarImagem={aoCarregarImagem} aoAbrirImagem={aoAbrirImagem} />}
              {m.chamada && (
              <div className="chat-chamada">
                <span className="chat-chamada-icone"><IconeVideo size={20} /></span>
                <span className="chat-chamada-texto">
                  <span className="chat-chamada-titulo">Chamada de vídeo</span>
                  <span className="chat-chamada-sub">Google Meet · {m.chamada.codigo}</span>
                </span>
                <a
                  className="btn btn-pequeno chat-chamada-entrar"
                  href={m.chamada.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                >
                  Entrar
                </a>
              </div>
            )}
            {m.gif && (
              <div className="chat-gif" style={{ aspectRatio: `${m.gif.largura} / ${m.gif.altura}` }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={m.gif.url} alt={m.gif.titulo || 'GIF'} loading="lazy" onLoad={(e) => aoCarregarImagem(e.currentTarget)} />
                <span className="chat-gif-selo">GIF</span>
              </div>
            )}
            {m.texto && (
              <div className={`chat-texto${soEmoji(m.texto) ? ' so-emoji' : ''}`}>
                {soEmoji(m.texto) ? m.texto : <TextoFormatado texto={m.texto} meuId={meuId} />}
              </div>
            )}
            </>
          )}
          <div className="chat-hora">
            {m.editadaEm && !m.apagada ? 'editada · ' : ''}
            {m.pendente ? 'enviando…' : hora(m.criadaEm)}
          </div>
        </div>
        {reacoes.length > 0 && (
          <ReacoesMensagem reacoes={reacoes} meuId={meuId} avatarDe={avatarDe} aoReagir={aoReagir} />
        )}
        {podeReagir && !modoSelecao && (
          <div className="chat-acoes">
            {REACOES.map((r) => (
              <button
                key={r.emoji}
                type="button"
                className={`chat-reagir${minhaAtual === r.emoji ? ' ativo' : ''}`}
                onClick={(e) => { e.stopPropagation(); e.currentTarget.blur(); aoReagir(r.emoji); }}
                aria-label={minhaAtual === r.emoji ? `Tirar reação: ${r.nome}` : r.nome}
                title={r.nome}
              >
                {r.emoji}
              </button>
            ))}
            <button
              type="button"
              className={`chat-reagir chat-reagir-mais${maisReacoes ? ' ativo' : ''}${minhaAtual && !REACOES.some((r) => r.emoji === minhaAtual) ? ' com-minha' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                const botao = e.currentTarget;
                setMaisReacoes((atual) => (atual ? null : botao));
              }}
              aria-label="Mais reações"
              aria-expanded={Boolean(maisReacoes)}
              title="Mais reações"
            >
              {/* A própria reação, se for uma das "outras", aparece no lugar do +. */}
              {minhaAtual && !REACOES.some((r) => r.emoji === minhaAtual) ? minhaAtual : <IconeMais size={16} />}
            </button>
            {maisReacoes && (
              <SeletorReacao ancora={maisReacoes} minha={minhaAtual} aoEscolher={aoReagir} aoFechar={fecharMaisReacoes} />
            )}
            <span className="chat-acoes-divisa" aria-hidden />
            <button
              className="btn-icone"
              onClick={(e) => { e.stopPropagation(); e.currentTarget.blur(); aoResponder(); }}
              aria-label="Responder"
              title="Responder"
            >
              <IconeResponder size={16} />
            </button>
            <button
              className="btn-icone"
              onClick={(e) => { e.stopPropagation(); e.currentTarget.blur(); aoEncaminhar(); }}
              aria-label="Encaminhar"
              title="Encaminhar"
            >
              <IconeEncaminhar size={16} />
            </button>
            {comAcoes && (
              <>
                {!audio && (
                  <button className="btn-icone" onClick={(e) => { e.stopPropagation(); aoEditar(); }} aria-label={m.arquivo ? 'Editar legenda' : 'Editar mensagem'} title={m.arquivo ? 'Editar legenda' : 'Editar'}>
                    <IconeLapis size={15} />
                  </button>
                )}
                <button className="btn-icone" onClick={(e) => { e.stopPropagation(); aoApagar(); }} aria-label="Apagar mensagem" title="Apagar">
                  <IconeLixeira size={15} />
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Apoio ─────────────────────────────────────────────────────────────── */

type Bloco = { chave: string; mensagem: MensagemUI; dia: string | null; continua: boolean };

/** Marca onde começa cada dia e quais mensagens continuam o bloco da anterior. */
function agrupar(mensagens: MensagemUI[]): Bloco[] {
  let diaAnterior = '';
  let anterior: MensagemUI | null = null;
  return mensagens.map((m) => {
    const data = new Date(m.criadaEm);
    const dia = data.toDateString();
    const novoDia = dia !== diaAnterior;
    const continua = !novoDia && anterior !== null && anterior.tipo === 'TEXTO' && m.tipo === 'TEXTO'
      && anterior.autorId === m.autorId
      && data.getTime() - new Date(anterior.criadaEm).getTime() < JUNTAR_MS;
    diaAnterior = dia;
    anterior = m;
    return { chave: m.id, mensagem: m, dia: novoDia ? rotuloDoDia(data) : null, continua };
  });
}

function rotuloDoDia(d: Date): string {
  const hoje = new Date();
  const ontem = new Date();
  ontem.setDate(hoje.getDate() - 1);
  if (d.toDateString() === hoje.toDateString()) return 'Hoje';
  if (d.toDateString() === ontem.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', {
    weekday: 'long', day: 'numeric', month: 'long',
    ...(d.getFullYear() !== hoje.getFullYear() ? { year: 'numeric' } : {}),
  });
}

function hora(iso: string): string {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

/** Hora para a lista: hoje mostra a hora; antes, a data curta. */
function horaCurta(iso: string): string {
  const d = new Date(iso);
  const hoje = new Date();
  if (d.toDateString() === hoje.toDateString()) return hora(iso);
  const ontem = new Date();
  ontem.setDate(hoje.getDate() - 1);
  if (d.toDateString() === ontem.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

/** Até três emojis e nada mais: a mensagem aparece grande, como nos apps de conversa. */
function soEmoji(texto: string): boolean {
  const t = texto.replace(/\s/g, '');
  if (!t || t.length > 24 || !/^[\p{Extended_Pictographic}\u200d\ufe0f\u{1F3FB}-\u{1F3FF}\u20e3]+$/u.test(t)) return false;
  // Segmenter conta 👍🏽 ou 👨‍💻 como um só; sem ele (navegador antigo), o tamanho já basta.
  if (typeof Intl.Segmenter !== 'function') return t.length <= 6;
  return [...new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }).segment(t)].length <= 3;
}

