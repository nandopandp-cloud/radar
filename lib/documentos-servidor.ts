import { randomUUID } from 'node:crypto';
import { sessaoAtual, type Sessao } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { apagarDoBucket, listarNoBucket, tamanhoNoBucket } from '@/lib/r2';
import { limparNome, limparTipo } from '@/lib/anexos';
import { topoEPassagem } from '@/lib/escopo-passagem';
import {
  mesmoNome, TAMANHO_MAXIMO_DOCUMENTO, TAMANHO_MAXIMO_DOCUMENTO_TEXTO, type DocumentoUI,
  type ModoDocumentos, type PastaUI,
} from '@/lib/documentos';

/**
 * O que uma pessoa sem acesso completo enxerga e onde pode mexer: as pastas
 * liberadas (ou compartilhadas) com tudo o que há abaixo delas, mais os
 * arquivos compartilhados um a um.
 */
export type Escopo = {
  /** Pastas liberadas por inteiro ("ver"/"editar"): ela não altera a pasta em si, só o conteúdo. */
  liberadas: Set<string>;
  /** O que aparece no primeiro nível da árvore dela (as demais pastas ficam dentro destas). */
  topo: Set<string>;
  /** Pastas liberadas e tudo abaixo delas: ela vê as subpastas e os arquivos. */
  pastas: Set<string>;
  /**
   * Pastas de passagem: aparecem só como caminho até as liberadas lá dentro.
   * Ela entra, vê apenas as subpastas que levam ao que foi liberado e nenhum
   * arquivo solto. Ex.: CLIENTES mostrando 3 dos 10 clientes.
   */
  passagem: Set<string>;
  /** Pastas onde ela pode mexer no conteúdo: as liberadas com "editar" e as de dentro. */
  editaveis: Set<string>;
  /** Arquivos compartilhados diretamente (a pasta deles pode não estar visível). */
  documentos: Set<string>;
};

export type AcessoOk = {
  sessao: Sessao;
  /**
   * "completo": gestor de documentos (ou conta com recursos experimentais, a
   * de teste) — vê tudo, mexe em tudo e decide as permissões.
   * "compartilhado": só o que foi liberado para a pessoa (ver `escopo`).
   */
  modo: ModoDocumentos;
  /** Nulo no modo completo. */
  escopo: Escopo | null;
};

type Acesso = AcessoOk | { erro: string; codigo: number };

/**
 * Quem pode usar a área de documentos, e como. Tudo é lido do banco a cada
 * chamada: tirar a marcação de gestor ou uma permissão corta o acesso na
 * hora, sem esperar o cookie da sessão expirar.
 */
export async function acessoADocumentos(): Promise<Acesso> {
  const sessao = await sessaoAtual();
  if (!sessao) return { erro: 'Não autenticado.', codigo: 401 };
  const usuario = await prisma.usuario.findUnique({
    where: { id: sessao.sub },
    select: {
      ativo: true, recursosExperimentais: true, gestorDocumentos: true,
      _count: { select: { compartilhamentos: true } },
    },
  });
  if (!usuario?.ativo) return { erro: 'Não autenticado.', codigo: 401 };
  if (usuario.gestorDocumentos || usuario.recursosExperimentais) {
    return { sessao, modo: 'completo', escopo: null };
  }
  if (usuario._count.compartilhamentos > 0) {
    return { sessao, modo: 'compartilhado', escopo: await escopoDe(sessao.sub) };
  }
  return { erro: 'Nenhuma pasta foi liberada para você ainda.', codigo: 403 };
}

/** Só gestores: compartilhar e cuidar das permissões. */
export async function acessoDeGestor(): Promise<Acesso> {
  const check = await acessoADocumentos();
  if ('erro' in check) return check;
  if (check.modo !== 'completo') {
    return { erro: 'Só os gestores de documentos podem fazer isso.', codigo: 403 };
  }
  return check;
}

const SEM_PERMISSAO = 'Você não tem permissão para alterar esta pasta.';

/** Pode criar pastas ou enviar arquivos dentro desta pasta? (null = primeiro nível) */
export function podeEditarDentro(a: AcessoOk, pastaId: string | null): boolean {
  if (!a.escopo) return true;
  return pastaId !== null && a.escopo.editaveis.has(pastaId);
}

/**
 * Pode renomear, mover, personalizar, duplicar ou excluir esta pasta? A pasta
 * liberada em si não: só o que está dentro dela.
 */
export function podeAlterarPasta(a: AcessoOk, pastaId: string): boolean {
  if (!a.escopo) return true;
  return a.escopo.editaveis.has(pastaId) && !a.escopo.liberadas.has(pastaId);
}

export function negado() {
  return { erro: SEM_PERMISSAO, codigo: 403 } as const;
}

export async function escopoDe(usuarioId: string): Promise<Escopo> {
  const itens = await prisma.compartilhamento.findMany({
    where: { usuarioId },
    select: { pastaId: true, documentoId: true, nivel: true },
  });
  const liberadas = new Set(itens.flatMap((i) => (i.pastaId && i.nivel !== 'passagem' ? [i.pastaId] : [])));
  const entradas = new Set(itens.flatMap((i) => (i.pastaId && i.nivel === 'passagem' ? [i.pastaId] : [])));
  const raizesEditaveis = itens.flatMap((i) => (i.pastaId && i.nivel === 'editar' ? [i.pastaId] : []));
  const documentos = new Set(itens.flatMap((i) => (i.documentoId ? [i.documentoId] : [])));
  const [pastas, editaveis, cadeias] = await Promise.all([
    idsDaSubarvoreDeVarias([...liberadas]),
    idsDaSubarvoreDeVarias(raizesEditaveis),
    ancestraisDeVarias([...liberadas, ...entradas]),
  ]);

  const { topo, passagem } = topoEPassagem(liberadas, entradas, cadeias);
  const pastasSet = new Set(pastas);
  for (const id of passagem) if (pastasSet.has(id)) passagem.delete(id);

  return { liberadas, topo, pastas: pastasSet, passagem, editaveis: new Set(editaveis), documentos };
}

/**
 * Para cada pasta, a lista das pastas acima dela, da mãe até o primeiro
 * nível — numa consulta recursiva só.
 */
async function ancestraisDeVarias(ids: string[]): Promise<Map<string, string[]>> {
  const mapa = new Map<string, string[]>(ids.map((id) => [id, []]));
  if (ids.length === 0) return mapa;
  const linhas = await prisma.$queryRaw<{ origem: string; id: string; profundidade: number }[]>`
    WITH RECURSIVE acima(origem, id, "paiId", profundidade) AS (
      SELECT p.id, p."paiId", pai."paiId", 1
        FROM "Pasta" p JOIN "Pasta" pai ON pai.id = p."paiId"
       WHERE p.id = ANY(${ids})
      UNION ALL
      SELECT a.origem, p.id, p."paiId", a.profundidade + 1
        FROM "Pasta" p JOIN acima a ON p.id = a."paiId"
    )
    SELECT origem, id, profundidade FROM acima ORDER BY origem, profundidade
  `;
  for (const l of linhas) mapa.get(l.origem)?.push(l.id);
  return mapa;
}

/** Pode ver o documento? Para o modo completo, sempre. */
export function enxergaDocumento(escopo: Escopo | null, doc: { id: string; pastaId: string }) {
  return !escopo || escopo.documentos.has(doc.id) || escopo.pastas.has(doc.pastaId);
}

/** Prefixo dos documentos no bucket — separado de anexos/, que tem a própria limpeza. */
export const PREFIXO = 'documentos/';

/**
 * Cada pessoa sobe dentro da própria pasta do bucket e só confirma chaves
 * dela, como nos anexos. O importador do Drive usa documentos/drive/.
 */
export function novaChaveDocumento(usuarioId: string): string {
  return `${PREFIXO}${usuarioId}/${randomUUID()}`;
}

export const SELECT_DOCUMENTO = {
  id: true, pastaId: true, nome: true, tipo: true, tamanho: true, origem: true,
  autorNome: true, modificadoEm: true, criadoEm: true,
  _count: { select: { compartilhamentos: true } },
} as const;

type LinhaDocumento = {
  id: string; pastaId: string; nome: string; tipo: string; tamanho: number; origem: string;
  autorNome: string; modificadoEm: Date; criadoEm: Date;
  _count: { compartilhamentos: number };
};

export function paraUI(d: LinhaDocumento): DocumentoUI {
  const { _count, ...resto } = d;
  return {
    ...resto,
    origem: d.origem === 'drive' ? 'drive' : 'upload',
    modificadoEm: d.modificadoEm.toISOString(),
    criadoEm: d.criadoEm.toISOString(),
    compartilhadoCom: _count.compartilhamentos,
  };
}

/**
 * As pastas com quantos arquivos cada uma tem direto nela. Sem escopo, todas;
 * com escopo, só as visíveis, e as compartilhadas viram raiz (paiId nulo),
 * porque quem as recebeu não enxerga onde elas ficam.
 */
export async function listarPastas(escopo: Escopo | null = null): Promise<PastaUI[]> {
  const filtro = escopo ? { id: { in: [...escopo.pastas, ...escopo.passagem] } } : {};
  const [pastas, contagens] = await Promise.all([
    prisma.pasta.findMany({
      where: filtro,
      select: {
        id: true, nome: true, paiId: true, cor: true, emoji: true, criadoPorNome: true,
        criadoEm: true, atualizadoEm: true, _count: { select: { compartilhamentos: true } },
      },
    }),
    prisma.documento.groupBy({
      by: ['pastaId'],
      where: escopo ? { pastaId: { in: [...escopo.pastas] } } : {},
      _count: { _all: true },
    }),
  ]);
  const porPasta = new Map(contagens.map((c) => [c.pastaId, c._count._all]));
  return pastas
    .map(({ _count, ...p }) => ({
      ...p,
      paiId: escopo?.topo.has(p.id) ? null : p.paiId,
      // Numa pasta de passagem os arquivos soltos não aparecem.
      arquivos: escopo?.passagem.has(p.id) ? 0 : porPasta.get(p.id) ?? 0,
      compartilhadaCom: escopo ? 0 : _count.compartilhamentos,
      editavel: !escopo || escopo.editaveis.has(p.id),
      raiz: Boolean(escopo?.liberadas.has(p.id)),
      passagem: Boolean(escopo?.passagem.has(p.id)),
      criadoEm: p.criadoEm.toISOString(),
      atualizadoEm: p.atualizadoEm.toISOString(),
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
}

/** Já existe uma pasta irmã com esse nome? Ignora caixa e acento. */
export async function nomeOcupado(paiId: string | null, nome: string, excetoId?: string) {
  const irmas = await prisma.pasta.findMany({
    where: { paiId, ...(excetoId ? { id: { not: excetoId } } : {}) },
    select: { nome: true },
  });
  return irmas.some((p) => mesmoNome(p.nome, nome));
}

/**
 * A pasta e todas as que estão abaixo dela, em qualquer nível, numa consulta
 * recursiva só. Vem em ordem de profundidade (pai antes de filho), o que a
 * cópia de pastas precisa para respeitar a chave estrangeira.
 */
export async function idsDaSubarvore(pastaId: string): Promise<string[]> {
  return idsDaSubarvoreDeVarias([pastaId]);
}

async function idsDaSubarvoreDeVarias(raizes: string[]): Promise<string[]> {
  if (raizes.length === 0) return [];
  const linhas = await prisma.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE sub(id, profundidade) AS (
      SELECT id, 0 FROM "Pasta" WHERE id = ANY(${raizes})
      UNION ALL
      SELECT p.id, s.profundidade + 1 FROM "Pasta" p JOIN sub s ON p."paiId" = s.id
    )
    SELECT id FROM sub GROUP BY id ORDER BY MIN(profundidade)
  `;
  return linhas.map((l) => l.id);
}

/**
 * Tira do bucket as chaves que nenhum documento usa mais. Chamada depois de
 * apagar as linhas: cópias feitas por "duplicar" dividem o mesmo objeto.
 * Não derruba a requisição — o que falhar, a limpeza diária leva.
 */
export async function apagarSeSemUso(chaves: string[]) {
  const unicas = [...new Set(chaves)];
  const emUso = new Set<string>();
  for (let i = 0; i < unicas.length; i += 1000) {
    const linhas = await prisma.documento.findMany({
      where: { chave: { in: unicas.slice(i, i + 1000) } },
      select: { chave: true },
    });
    for (const l of linhas) emUso.add(l.chave);
  }
  const livres = unicas.filter((c) => !emUso.has(c));
  for (let i = 0; i < livres.length; i += 10) {
    await Promise.all(
      livres.slice(i, i + 10).map((c) =>
        apagarDoBucket(c).catch((e) => console.error('[documentos] R2:', e)),
      ),
    );
  }
}

export type DocumentoConfirmado = { nome: string; tipo: string; tamanho: number; chave: string };

type Resultado = { ok: true; valor: DocumentoConfirmado[] } | { ok: false; erro: string };

/** Confere no bucket o que o navegador diz ter enviado. O tamanho vem do R2, não do cliente. */
export async function confirmarDocumentos(lista: unknown[], usuarioId: string): Promise<Resultado> {
  const pasta = `${PREFIXO}${usuarioId}/`;
  const entradas = [];

  for (const entrada of lista) {
    if (!entrada || typeof entrada !== 'object') return { ok: false, erro: 'Arquivo inválido.' };
    const { nome, tipo, chave } = entrada as Record<string, unknown>;
    if (typeof nome !== 'string' || !nome.trim()) return { ok: false, erro: 'Arquivo sem nome.' };
    if (
      typeof chave !== 'string' ||
      !chave.startsWith(pasta) ||
      !/^[0-9a-f-]{36}$/.test(chave.slice(pasta.length))
    ) {
      return { ok: false, erro: 'Arquivo inválido.' };
    }
    entradas.push({ nome: limparNome(nome), tipo: limparTipo(tipo), chave });
  }

  const tamanhos = await Promise.all(entradas.map((e) => tamanhoNoBucket(e.chave)));
  const valor: DocumentoConfirmado[] = [];
  for (let i = 0; i < entradas.length; i++) {
    const tamanho = tamanhos[i];
    if (tamanho === null) {
      return { ok: false, erro: `"${entradas[i].nome}" não chegou ao armazenamento. Envie de novo.` };
    }
    if (tamanho > TAMANHO_MAXIMO_DOCUMENTO) {
      await apagarDoBucket(entradas[i].chave);
      return { ok: false, erro: `Cada arquivo pode ter no máximo ${TAMANHO_MAXIMO_DOCUMENTO_TEXTO}.` };
    }
    valor.push({ ...entradas[i], tamanho });
  }
  return { ok: true, valor };
}

/** Folga para não apagar um arquivo que acabou de subir e ainda vai ser registrado. */
const CARENCIA_MS = 24 * 60 * 60 * 1000;
const MAXIMO_POR_LIMPEZA = 300;

/**
 * Remove de documentos/ o que nenhuma linha usa: envios nunca confirmados e
 * arquivos de pastas excluídas cuja remoção no R2 falhou na hora.
 */
export async function limparOrfaosDocumentos(): Promise<number> {
  const limite = Date.now() - CARENCIA_MS;
  const antigos = (await listarNoBucket(PREFIXO))
    .filter((o) => o.modificadoEm.getTime() < limite)
    .map((o) => o.chave);

  const usadas = new Set<string>();
  for (let i = 0; i < antigos.length; i += 1000) {
    const linhas = await prisma.documento.findMany({
      where: { chave: { in: antigos.slice(i, i + 1000) } },
      select: { chave: true },
    });
    for (const l of linhas) usadas.add(l.chave);
  }

  const orfas = antigos.filter((c) => !usadas.has(c)).slice(0, MAXIMO_POR_LIMPEZA);
  await apagarSeSemUso(orfas);
  return orfas.length;
}

/**
 * Marca da árvore de pastas: muda sempre que algo que a árvore mostra muda
 * (pastas criadas, renomeadas, movidas ou apagadas; arquivos entrando, saindo
 * ou trocando de pasta; tamanho total; compartilhamentos e o nível de cada um).
 * Custa poucos bytes para sair do banco — a árvore inteira são ~3 MB —, e
 * serve para mandar só o que mudou (ver /api/documentos/pastas).
 */
export type MarcaArvore = {
  /** Última alteração de pasta (ISO, ms) e quantas pastas existem. */
  t: string; n: number; p: string;
  /** Arquivos: quantos, tamanho total e em quais pastas (hash). */
  d: string;
  /** Compartilhamentos. */
  c: string;
};

export async function marcaDaArvore(): Promise<MarcaArvore> {
  const [l] = await prisma.$queryRaw<{ t: Date | null; n: number; p: string; d: string; c: string }[]>`
    SELECT
      (SELECT max("atualizadoEm") FROM "Pasta") AS t,
      (SELECT count(*)::int FROM "Pasta") AS n,
      (SELECT coalesce(sum(hashtext(coalesce("paiId", ''))), 0)::text FROM "Pasta") AS p,
      (SELECT count(*) || ':' || coalesce(sum("tamanho"), 0) || ':' || coalesce(sum(hashtext("pastaId")), 0)
         FROM "Documento") AS d,
      (SELECT count(*) || ':' || coalesce(max("criadoEm")::text, '') || ':' || coalesce(sum(hashtext(coalesce("pastaId", '') || coalesce("documentoId", '') || "usuarioId" || "nivel")), 0)
         FROM "Compartilhamento") AS c`;
  return { t: l.t ? l.t.toISOString() : '', n: l.n, p: l.p, d: l.d, c: l.c };
}

const CAMPOS_PASTA = {
  id: true, nome: true, paiId: true, cor: true, emoji: true, criadoPorNome: true,
  criadoEm: true, atualizadoEm: true,
} as const;

/**
 * O que mudou na árvore (modo completo) desde a marca que o navegador tem.
 * Pastas: só as alteradas desde então (e a lista de ids, se alguma sumiu).
 * Contagens de arquivos e de compartilhamentos: inteiras, mas só se mudaram.
 */
export async function mudancasNaArvore(desde: MarcaArvore, agora: MarcaArvore) {
  const alteradas = desde.t
    ? await prisma.pasta.findMany({ where: { atualizadoEm: { gte: new Date(desde.t) } }, select: CAMPOS_PASTA })
    : [];
  const novas = desde.t ? alteradas.filter((x) => x.criadoEm >= new Date(desde.t)).length : 0;
  // Sumiu pasta (apagada, ou levada junto com a pasta de cima): manda os ids que existem.
  const ids = agora.n !== desde.n + novas
    ? (await prisma.pasta.findMany({ select: { id: true } })).map((x) => x.id)
    : null;
  const [contagens, compartilhadas] = await Promise.all([
    agora.d !== desde.d
      ? prisma.documento.groupBy({ by: ['pastaId'], _count: { _all: true } })
      : Promise.resolve(null),
    agora.c !== desde.c
      ? prisma.compartilhamento.groupBy({ by: ['pastaId'], where: { pastaId: { not: null } }, _count: { _all: true } })
      : Promise.resolve(null),
  ]);
  return {
    pastas: alteradas.map((x) => ({
      ...x,
      criadoEm: x.criadoEm.toISOString(),
      atualizadoEm: x.atualizadoEm.toISOString(),
    })),
    ids,
    contagens: contagens ? contagens.map((c) => [c.pastaId, c._count._all] as [string, number]) : null,
    compartilhadas: compartilhadas
      ? compartilhadas.map((c) => [c.pastaId!, c._count._all] as [string, number])
      : null,
  };
}
