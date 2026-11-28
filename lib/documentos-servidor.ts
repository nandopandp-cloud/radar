import { randomUUID } from 'node:crypto';
import { sessaoAtual, type Sessao } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { apagarDoBucket, listarNoBucket, tamanhoNoBucket } from '@/lib/r2';
import { limparNome, limparTipo } from '@/lib/anexos';
import {
  mesmoNome, TAMANHO_MAXIMO_DOCUMENTO, TAMANHO_MAXIMO_DOCUMENTO_TEXTO, type DocumentoUI,
  type ModoDocumentos, type PastaUI,
} from '@/lib/documentos';

type Acesso =
  | { sessao: Sessao; modo: ModoDocumentos }
  | { erro: string; codigo: number };

/**
 * Quem pode usar a área de documentos, e como.
 *
 * - "completo": a área está liberada para a conta. Enquanto ela está em
 *   avaliação, é quem tem os recursos experimentais (a conta de demonstração).
 * - "compartilhado": a conta não tem a área, mas alguém compartilhou com ela
 *   uma pasta ou um arquivo. Só leitura, e só do que foi compartilhado.
 *
 * Tudo é lido do banco a cada chamada: desligar a flag ou remover um
 * compartilhamento corta o acesso na hora, sem esperar o cookie expirar.
 */
export async function acessoADocumentos(): Promise<Acesso> {
  const sessao = await sessaoAtual();
  if (!sessao) return { erro: 'Não autenticado.', codigo: 401 };
  const usuario = await prisma.usuario.findUnique({
    where: { id: sessao.sub },
    select: { ativo: true, recursosExperimentais: true, _count: { select: { compartilhamentos: true } } },
  });
  if (!usuario?.ativo) return { erro: 'Não autenticado.', codigo: 401 };
  if (usuario.recursosExperimentais) return { sessao, modo: 'completo' };
  if (usuario._count.compartilhamentos > 0) return { sessao, modo: 'compartilhado' };
  return { erro: 'A área de documentos ainda não está liberada para a sua conta.', codigo: 403 };
}

/** Para ações que alteram algo: quem só recebeu compartilhamentos apenas lê. */
export async function acessoCompleto(): Promise<
  { sessao: Sessao } | { erro: string; codigo: number }
> {
  const check = await acessoADocumentos();
  if ('erro' in check) return check;
  if (check.modo !== 'completo') {
    return { erro: 'Você tem acesso só de leitura ao que foi compartilhado com você.', codigo: 403 };
  }
  return { sessao: check.sessao };
}

/**
 * O que uma pessoa em modo "compartilhado" enxerga: as pastas compartilhadas
 * com tudo o que há abaixo delas, mais os arquivos compartilhados um a um.
 */
export type Escopo = {
  /** Pastas compartilhadas diretamente — viram a raiz da árvore dela. */
  raizes: Set<string>;
  /** Raízes e todas as subpastas. */
  pastas: Set<string>;
  /** Arquivos compartilhados diretamente (a pasta deles pode não estar visível). */
  documentos: Set<string>;
};

export async function escopoDe(usuarioId: string): Promise<Escopo> {
  const itens = await prisma.compartilhamento.findMany({
    where: { usuarioId },
    select: { pastaId: true, documentoId: true },
  });
  const raizes = new Set(itens.flatMap((i) => (i.pastaId ? [i.pastaId] : [])));
  const documentos = new Set(itens.flatMap((i) => (i.documentoId ? [i.documentoId] : [])));
  const pastas = new Set(await idsDaSubarvoreDeVarias([...raizes]));
  return { raizes, pastas, documentos };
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
  const filtro = escopo ? { id: { in: [...escopo.pastas] } } : {};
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
      paiId: escopo?.raizes.has(p.id) ? null : p.paiId,
      arquivos: porPasta.get(p.id) ?? 0,
      compartilhadaCom: escopo ? 0 : _count.compartilhamentos,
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

/** A pasta e todas as que estão abaixo dela, em qualquer nível, nível a nível. */
export async function idsDaSubarvore(pastaId: string): Promise<string[]> {
  return idsDaSubarvoreDeVarias([pastaId]);
}

async function idsDaSubarvoreDeVarias(raizes: string[]): Promise<string[]> {
  const vistos = new Set(raizes);
  const ids = [...raizes];
  let nivel = [...raizes];
  while (nivel.length > 0) {
    const filhas = await prisma.pasta.findMany({
      where: { paiId: { in: nivel } },
      select: { id: true },
    });
    nivel = filhas.map((f) => f.id).filter((id) => !vistos.has(id));
    for (const id of nivel) vistos.add(id);
    ids.push(...nivel);
  }
  return ids;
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
    if (tamanho === 0) return { ok: false, erro: `"${entradas[i].nome}" está vazio.` };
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
