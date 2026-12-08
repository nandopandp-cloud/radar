import { createHash, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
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
  usuarioId: string;
  /** Pastas liberadas por inteiro ("ver"/"editar"): ela não altera a pasta em si, só o conteúdo. */
  liberadas: Set<string>;
  /** O que aparece no primeiro nível da árvore dela (as demais pastas ficam dentro destas). */
  topo: Set<string>;
  /**
   * Pastas de passagem: aparecem só como caminho até as liberadas lá dentro.
   * Ela entra, vê apenas as subpastas que levam ao que foi liberado e nenhum
   * arquivo solto. Ex.: CLIENTES mostrando 3 dos 10 clientes.
   */
  passagem: Set<string>;
  /** Pastas liberadas com "editar": ela mexe no conteúdo delas e de tudo abaixo. */
  raizesEditaveis: Set<string>;
  /** Arquivos compartilhados diretamente (a pasta deles pode não estar visível). */
  documentos: Set<string>;
  /**
   * As pastas acima de cada pasta já consultada (da mãe até o primeiro nível).
   * "Está dentro do que foi liberado?" se responde por elas — nunca trazendo
   * do banco a lista inteira do que está abaixo das liberadas, que chega a
   * 14 mil pastas e saía do banco a cada chamada da área de documentos.
   */
  cadeias: Map<string, string[]>;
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
/**
 * Só confere se a pessoa entra na área de documentos, sem montar o escopo —
 * para o que não depende de pasta (ex.: as edições no Google dela mesma).
 */
export async function sessaoComDocumentos(): Promise<{ sessao: Sessao } | { erro: string; codigo: number }> {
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
  if (!usuario.gestorDocumentos && !usuario.recursosExperimentais && usuario._count.compartilhamentos === 0) {
    return { erro: 'Nenhuma pasta foi liberada para você ainda.', codigo: 403 };
  }
  return { sessao };
}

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

/**
 * Para cada pasta: ela está dentro de uma liberada (vê as subpastas e os
 * arquivos)? E dentro de uma liberada com "editar"? Pergunta ao banco só as
 * pastas acima das que ainda não foram consultadas — poucas linhas.
 */
export async function situacaoDasPastas(
  escopo: Escopo,
  ids: string[],
): Promise<Map<string, { visivel: boolean; editavel: boolean }>> {
  const faltam = [...new Set(ids)].filter((id) => !escopo.cadeias.has(id));
  if (faltam.length > 0) {
    for (const [id, acima] of await ancestraisDeVarias(faltam)) escopo.cadeias.set(id, acima);
  }
  return new Map(ids.map((id) => {
    const linha = [id, ...(escopo.cadeias.get(id) ?? [])];
    return [id, {
      visivel: linha.some((x) => escopo.liberadas.has(x)),
      editavel: linha.some((x) => escopo.raizesEditaveis.has(x)),
    }];
  }));
}

async function situacaoDaPasta(escopo: Escopo, pastaId: string) {
  return (await situacaoDasPastas(escopo, [pastaId])).get(pastaId)!;
}

/** Pasta liberada por inteiro, ou dentro de uma: ela vê as subpastas e os arquivos. */
export async function enxergaPasta(escopo: Escopo | null, pastaId: string): Promise<boolean> {
  return !escopo || (await situacaoDaPasta(escopo, pastaId)).visivel;
}

/** Pode criar pastas ou enviar arquivos dentro desta pasta? (null = primeiro nível) */
export async function podeEditarDentro(a: AcessoOk, pastaId: string | null): Promise<boolean> {
  if (!a.escopo) return true;
  return pastaId !== null && (await situacaoDaPasta(a.escopo, pastaId)).editavel;
}

/**
 * Pode renomear, mover, personalizar, duplicar ou excluir esta pasta? A pasta
 * liberada em si não: só o que está dentro dela.
 */
export async function podeAlterarPasta(a: AcessoOk, pastaId: string): Promise<boolean> {
  if (!a.escopo) return true;
  return !a.escopo.liberadas.has(pastaId) && (await situacaoDaPasta(a.escopo, pastaId)).editavel;
}

/**
 * As pastas que a pessoa vê por inteiro (as liberadas e tudo abaixo delas),
 * com "editavel", para usar dentro de uma consulta: o banco resolve a árvore
 * sozinho e devolve só o resultado, sem a lista de ids ir e voltar.
 */
function cteVisiveis(usuarioId: string) {
  return Prisma.sql`
    WITH RECURSIVE sub(id, editavel) AS (
      SELECT c."pastaId", c.nivel = 'editar'
        FROM "Compartilhamento" c
       WHERE c."usuarioId" = ${usuarioId} AND c."pastaId" IS NOT NULL AND c.nivel <> 'passagem'
      UNION ALL
      SELECT p.id, s.editavel FROM "Pasta" p JOIN sub s ON p."paiId" = s.id
    ),
    visiveis AS (SELECT id, bool_or(editavel) AS editavel FROM sub GROUP BY id)`;
}

/**
 * Ids dos arquivos que a pessoa vê (nas pastas liberadas ou compartilhados um
 * a um), filtrados e ordenados no banco — só os ids saem de lá.
 */
export async function idsDeDocumentosVisiveis(
  escopo: Escopo,
  { busca, ordem, limite }: { busca?: string; ordem: 'modificadoEm' | 'criadoEm'; limite: number },
): Promise<string[]> {
  const filtroNome = busca
    ? Prisma.sql`AND d.nome ILIKE ${`%${busca.replace(/[\\%_]/g, '\\$&')}%`}`
    : Prisma.empty;
  const ordenar = ordem === 'modificadoEm' ? Prisma.sql`d."modificadoEm"` : Prisma.sql`d."criadoEm"`;
  const linhas = await prisma.$queryRaw<{ id: string }[]>`
    ${cteVisiveis(escopo.usuarioId)}
    SELECT d.id FROM "Documento" d
     WHERE (d."pastaId" IN (SELECT id FROM visiveis) OR d.id = ANY(${[...escopo.documentos]}))
       ${filtroNome}
     ORDER BY ${ordenar} DESC
     LIMIT ${limite}`;
  return linhas.map((l) => l.id);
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
  const raizesEditaveis = new Set(itens.flatMap((i) => (i.pastaId && i.nivel === 'editar' ? [i.pastaId] : [])));
  const documentos = new Set(itens.flatMap((i) => (i.documentoId ? [i.documentoId] : [])));
  const cadeias = await ancestraisDeVarias([...liberadas, ...entradas]);
  const { topo, passagem } = topoEPassagem(liberadas, entradas, cadeias);

  const escopo: Escopo = {
    usuarioId, liberadas, topo, passagem, raizesEditaveis, documentos, cadeias: new Map(cadeias),
  };
  // Pasta de passagem que já está dentro de uma liberada por inteiro é pasta comum.
  for (const [id, s] of await situacaoDasPastas(escopo, [...passagem])) if (s.visivel) passagem.delete(id);
  return escopo;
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
export async function enxergaDocumento(escopo: Escopo | null, doc: { id: string; pastaId: string }) {
  return !escopo || escopo.documentos.has(doc.id) || (await situacaoDaPasta(escopo, doc.pastaId)).visivel;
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
  if (escopo) {
    const [pastas, contagens] = await Promise.all([pastasDoEscopo(escopo), contagensDoEscopo(escopo)]);
    return pastas
      .map((p) => ({ ...pastaDoEscopoParaUI(escopo, p), arquivos: escopo.passagem.has(p.id) ? 0 : contagens.get(p.id) ?? 0 }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
  }
  const [pastas, contagens] = await Promise.all([
    prisma.pasta.findMany({
      select: {
        id: true, nome: true, paiId: true, cor: true, emoji: true, criadoPorNome: true,
        criadoEm: true, atualizadoEm: true, _count: { select: { compartilhamentos: true } },
      },
    }),
    prisma.documento.groupBy({ by: ['pastaId'], _count: { _all: true } }),
  ]);
  const porPasta = new Map(contagens.map((c) => [c.pastaId, c._count._all]));
  return pastas
    .map(({ _count, ...p }) => ({
      ...p,
      arquivos: porPasta.get(p.id) ?? 0,
      compartilhadaCom: _count.compartilhamentos,
      editavel: true,
      raiz: false,
      passagem: false,
      criadoEm: p.criadoEm.toISOString(),
      atualizadoEm: p.atualizadoEm.toISOString(),
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
}

type PastaDoEscopo = {
  id: string; nome: string; paiId: string | null; cor: string | null; emoji: string | null;
  criadoPorNome: string | null; criadoEm: Date; atualizadoEm: Date; editavel: boolean;
};

/**
 * As pastas que a pessoa vê: as liberadas com tudo abaixo delas (resolvido no
 * banco) e as de passagem. Com `desde`, só as alteradas a partir daí.
 */
async function pastasDoEscopo(escopo: Escopo, desde?: Date): Promise<PastaDoEscopo[]> {
  const filtro = desde ? Prisma.sql`WHERE p."atualizadoEm" >= ${desde}` : Prisma.empty;
  const [visiveis, passagem] = await Promise.all([
    prisma.$queryRaw<PastaDoEscopo[]>`
      ${cteVisiveis(escopo.usuarioId)}
      SELECT p.id, p.nome, p."paiId", p.cor, p.emoji, p."criadoPorNome", p."criadoEm", p."atualizadoEm", v.editavel
        FROM "Pasta" p JOIN visiveis v ON v.id = p.id
      ${filtro}`,
    escopo.passagem.size > 0
      ? prisma.pasta.findMany({
        where: { id: { in: [...escopo.passagem] }, ...(desde ? { atualizadoEm: { gte: desde } } : {}) },
        select: CAMPOS_PASTA,
      })
      : Promise.resolve([]),
  ]);
  // Passagem fica fora das liberadas, então nunca é editável.
  return [...visiveis, ...passagem.map((p) => ({ ...p, editavel: false }))];
}

/** Quantos arquivos cada pasta visível tem direto nela (passagem não mostra arquivos). */
async function contagensDoEscopo(escopo: Escopo): Promise<Map<string, number>> {
  const linhas = await prisma.$queryRaw<{ id: string; n: number }[]>`
    ${cteVisiveis(escopo.usuarioId)}
    SELECT d."pastaId" AS id, count(*)::int AS n
      FROM "Documento" d
     WHERE d."pastaId" IN (SELECT id FROM visiveis)
     GROUP BY d."pastaId"`;
  return new Map(linhas.map((l) => [l.id, l.n]));
}

/** Como a pasta aparece para quem só recebeu liberações (sem a contagem de arquivos). */
function pastaDoEscopoParaUI(escopo: Escopo, p: PastaDoEscopo): Omit<PastaUI, 'arquivos'> {
  return {
    id: p.id, nome: p.nome, cor: p.cor, emoji: p.emoji, criadoPorNome: p.criadoPorNome,
    // As compartilhadas viram raiz: quem as recebeu não enxerga onde elas ficam.
    paiId: escopo.topo.has(p.id) ? null : p.paiId,
    compartilhadaCom: 0,
    editavel: p.editavel,
    raiz: escopo.liberadas.has(p.id),
    passagem: escopo.passagem.has(p.id),
    criadoEm: p.criadoEm.toISOString(),
    atualizadoEm: p.atualizadoEm.toISOString(),
  };
}

/** Os arquivos compartilhados um a um cuja pasta ela não vê (aparecem soltos). */
export async function avulsosDoEscopo(escopo: Escopo): Promise<DocumentoUI[]> {
  if (escopo.documentos.size === 0) return [];
  const docs = await prisma.documento.findMany({
    where: { id: { in: [...escopo.documentos] } },
    select: SELECT_DOCUMENTO,
    orderBy: { nome: 'asc' },
  });
  const situacao = await situacaoDasPastas(escopo, docs.map((d) => d.pastaId));
  return docs
    .filter((d) => !situacao.get(d.pastaId)?.visivel)
    .map((d) => ({ ...paraUI(d), compartilhadoCom: 0 }));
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
  /** Modo de quem recebeu a cópia (cópias antigas, sem isto, são do modo completo). */
  m?: ModoDocumentos;
  /**
   * Só no modo compartilhado: o que foi liberado (hash), quantas pastas ela vê
   * e quantas pode editar, e os arquivos nessas pastas (quantos e onde).
   */
  e?: string;
  s?: string;
  ds?: string;
};

/** A parte da marca que é só da pessoa no modo compartilhado (um pouco de bytes). */
export async function marcaDoEscopo(escopo: Escopo): Promise<Pick<MarcaArvore, 'e' | 's' | 'ds'>> {
  const [l] = await prisma.$queryRaw<{ s: string; ds: string }[]>`
    ${cteVisiveis(escopo.usuarioId)}
    SELECT
      (SELECT count(*) || ':' || count(*) FILTER (WHERE editavel) FROM visiveis) AS s,
      (SELECT count(*) || ':' || coalesce(sum(hashtext(d."pastaId")), 0)
         FROM "Documento" d WHERE d."pastaId" IN (SELECT id FROM visiveis)) AS ds`;
  const ordenados = (s: Set<string>) => [...s].sort();
  const e = createHash('sha1')
    .update(JSON.stringify([
      ordenados(escopo.liberadas), ordenados(escopo.topo), ordenados(escopo.passagem),
      ordenados(escopo.raizesEditaveis), ordenados(escopo.documentos),
    ]))
    .digest('base64url');
  return { e, s: l.s, ds: l.ds };
}

/**
 * O que mudou na árvore de quem só recebeu liberações, desde a marca da cópia
 * dela. Null quando o melhor é mandar a árvore inteira (mudou o que foi
 * liberado, ou quantas pastas ela pode editar).
 */
export async function mudancasNoEscopo(escopo: Escopo, desde: MarcaArvore, agora: MarcaArvore) {
  const [visiveisAntes, editaveisAntes] = (desde.s ?? '').split(':');
  const [visiveisAgora, editaveisAgora] = (agora.s ?? '').split(':');
  if (!desde.t || desde.e !== agora.e || editaveisAntes !== editaveisAgora || desde.ds === undefined) return null;
  const alteradas = await pastasDoEscopo(escopo, new Date(desde.t));
  // Criada no mesmo instante da marca já estava na cópia: nova é só depois dela.
  const novas = alteradas.filter((p) => !escopo.passagem.has(p.id) && p.criadoEm > new Date(desde.t)).length;
  // Sumiu pasta (apagada ou levada para fora do que foi liberado): manda os ids que ela vê.
  const ids = Number(visiveisAgora) !== Number(visiveisAntes) + novas
    ? [
      ...(await prisma.$queryRaw<{ id: string }[]>`${cteVisiveis(escopo.usuarioId)} SELECT id FROM visiveis`).map((l) => l.id),
      ...escopo.passagem,
    ]
    : null;
  const [contagens, avulsos] = await Promise.all([
    agora.ds !== desde.ds ? contagensDoEscopo(escopo) : Promise.resolve(null),
    avulsosDoEscopo(escopo),
  ]);
  return {
    pastas: alteradas.map((p) => pastaDoEscopoParaUI(escopo, p)),
    ids,
    contagens: contagens ? [...contagens] : null,
    compartilhadas: null,
    avulsos,
  };
}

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
  // Criada no mesmo instante da marca já estava na cópia: nova é só depois dela.
  const novas = desde.t ? alteradas.filter((x) => x.criadoEm > new Date(desde.t)).length : 0;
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
