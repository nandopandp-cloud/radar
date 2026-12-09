import { randomUUID } from 'node:crypto';
import Pusher from 'pusher';
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { MARCA_MENCAO, mencionados, semFormatacao } from '@/lib/formato';
import { sessaoAtual, type Sessao } from '@/lib/auth';
import { limparNome, limparTipo, TAMANHO_MAXIMO, TAMANHO_MAXIMO_TEXTO } from '@/lib/anexos';
import { apagarDoBucket, copiarNoBucket, listarNoBucket, tamanhoNoBucket } from '@/lib/r2';
import {
  canalDoUsuario, DURACAO_MAXIMA_AUDIO, EVENTO_CONVERSA, EVENTO_MENSAGEM,
  chamadaValida, chaveDireta, type CitacaoUI, gifValido, type ConversaUI, descricaoDoArquivo, type MensagemUI, type ReacaoUI,
} from '@/lib/chat';

/* ── Quem usa o chat ───────────────────────────────────────────────────── */

/**
 * Enquanto o chat está em avaliação, só quem tem os recursos experimentais o
 * vê. CHAT_PARA_TODOS=1 na Vercel libera para a equipe inteira.
 */
export function chatParaTodos(): boolean {
  return process.env.CHAT_PARA_TODOS === '1';
}

export function chatLiberadoPara(u: { recursosExperimentais: boolean }): boolean {
  return chatParaTodos() || u.recursosExperimentais;
}

type Negado = { erro: string; codigo: 401 | 403 | 404 };

export function negado(n: Negado) {
  return NextResponse.json({ erro: n.erro }, { status: n.codigo });
}

/**
 * Sessão de quem pode usar o chat. Quem entrou na conta de outra pessoa por
 * link de acesso não abre as conversas dela: são particulares, e o link
 * existe para suporte nas demandas.
 */
export async function sessaoDoChat(): Promise<{ ok: true; sessao: Sessao } | Negado> {
  const sessao = await sessaoAtual();
  if (!sessao) return { erro: 'Não autenticado.', codigo: 401 };
  if (sessao.personificadoPor) {
    return { erro: 'As conversas ficam fechadas enquanto você está na conta de outra pessoa.', codigo: 403 };
  }
  const u = await prisma.usuario.findUnique({
    where: { id: sessao.sub },
    select: { ativo: true, recursosExperimentais: true },
  });
  if (!u?.ativo || !chatLiberadoPara(u)) return { erro: 'O chat ainda não foi liberado para você.', codigo: 403 };
  return { ok: true, sessao };
}

/** A participação de quem pede na conversa — ou 404, sem dizer se ela existe. */
export async function participacao(conversaId: string, usuarioId: string) {
  const p = await prisma.participanteConversa.findUnique({
    where: { conversaId_usuarioId: { conversaId, usuarioId } },
    select: { administrador: true, limpaAte: true, conversa: { select: { id: true, tipo: true, nome: true } } },
  });
  return p;
}

export const CONVERSA_NAO_ENCONTRADA: Negado = { erro: 'Conversa não encontrada.', codigo: 404 };

/* ── Formato que a tela recebe ─────────────────────────────────────────── */

export const SELECAO_MENSAGEM = {
  id: true,
  conversaId: true,
  autorId: true,
  texto: true,
  tipo: true,
  criadaEm: true,
  editadaEm: true,
  apagadaEm: true,
  arquivoNome: true,
  arquivoTipo: true,
  arquivoTamanho: true,
  audioDuracao: true,
  gif: true,
  chamada: true,
  encaminhada: true,
  autor: { select: { nome: true } },
  respostaA: {
    select: {
      id: true, autorId: true, texto: true, apagadaEm: true, arquivoNome: true, arquivoTipo: true,
      arquivoTamanho: true, audioDuracao: true, gif: true, chamada: true, autor: { select: { nome: true } },
    },
  },
  reacoes: {
    orderBy: { criadaEm: 'asc' },
    select: { emoji: true, usuarioId: true, usuario: { select: { nome: true } } },
  },
} satisfies Prisma.MensagemSelect;

type MensagemBanco = Prisma.MensagemGetPayload<{ select: typeof SELECAO_MENSAGEM }>;

export function mensagemUI(m: MensagemBanco): MensagemUI {
  return {
    id: m.id,
    conversaId: m.conversaId,
    autorId: m.autorId,
    autorNome: m.autor?.nome ?? null,
    texto: m.apagadaEm ? '' : m.texto,
    tipo: m.tipo === 'SISTEMA' ? 'SISTEMA' : 'TEXTO',
    criadaEm: m.criadaEm.toISOString(),
    editadaEm: m.editadaEm?.toISOString() ?? null,
    apagada: Boolean(m.apagadaEm),
    arquivo: m.arquivoNome && !m.apagadaEm
      ? {
        nome: m.arquivoNome,
        tipo: m.arquivoTipo ?? 'application/octet-stream',
        tamanho: m.arquivoTamanho ?? 0,
        duracao: m.audioDuracao,
      }
      : null,
    gif: m.apagadaEm ? null : gifValido(m.gif),
    chamada: m.apagadaEm ? null : chamadaValida(m.chamada),
    encaminhada: m.encaminhada,
    reacoes: m.apagadaEm ? [] : agruparReacoes(m.reacoes),
    resposta: m.respostaA && !m.apagadaEm ? citacao(m.respostaA) : null,
  };
}

/** O tamanho do trecho citado: o balão mostra duas linhas, o resto não precisa ir. */
const TAMANHO_TRECHO = 160;

function citacao(r: NonNullable<MensagemBanco['respostaA']>): CitacaoUI {
  const apagada = Boolean(r.apagadaEm);
  let trecho = '';
  if (!apagada) {
    const texto = semFormatacao(r.texto).replace(/\s+/g, ' ').trim();
    trecho = texto || (r.chamada ? 'Chamada de vídeo' : r.gif ? 'GIF' : r.arquivoNome
      ? descricaoDoArquivo({ nome: r.arquivoNome, tipo: r.arquivoTipo ?? '', tamanho: r.arquivoTamanho ?? 0, duracao: r.audioDuracao })
      : '');
    if (trecho.length > TAMANHO_TRECHO) trecho = `${trecho.slice(0, TAMANHO_TRECHO - 1)}…`;
  }
  return { id: r.id, autorId: r.autorId, autorNome: r.autor?.nome ?? null, trecho, apagada };
}

/** Junta as reações por emoji, na ordem da primeira vez que cada uma apareceu. */
function agruparReacoes(lista: MensagemBanco['reacoes']): ReacaoUI[] {
  const grupos = new Map<string, ReacaoUI>();
  for (const r of lista) {
    const g = grupos.get(r.emoji) ?? { emoji: r.emoji, pessoas: [] };
    g.pessoas.push({ id: r.usuarioId, nome: r.usuario.nome });
    grupos.set(r.emoji, g);
  }
  return [...grupos.values()];
}

/** As conversas de uma pessoa, com a última mensagem e quantas ela não leu. */
export async function conversasDe(
  usuarioId: string,
  soEstas?: string[],
  /** Inclui conversa direta ainda vazia aberta pela outra pessoa (quando pedida pelo id). */
  mostrarVazias = false,
): Promise<ConversaUI[]> {
  const conversas = await prisma.conversa.findMany({
    where: {
      participantes: { some: { usuarioId } },
      ...(soEstas ? { id: { in: soEstas } } : {}),
    },
    orderBy: { ultimaEm: 'desc' },
    select: {
      id: true,
      tipo: true,
      nome: true,
      criadaPorId: true,
      ultimaEm: true,
      participantes: {
        orderBy: { entrouEm: 'asc' },
        select: { administrador: true, limpaAte: true, usuario: { select: { id: true, nome: true, ativo: true } } },
      },
      mensagens: { orderBy: { criadaEm: 'desc' }, take: 1, select: SELECAO_MENSAGEM },
    },
  });
  if (conversas.length === 0) return [];

  const contagens = await prisma.$queryRaw<{ conversaId: string; n: number; mencoes: number }[]>`
    SELECT m."conversaId", count(*)::int AS n,
      count(*) FILTER (WHERE m."texto" LIKE ${`%{{@${usuarioId}:%`})::int AS mencoes
    FROM "Mensagem" m
    JOIN "ParticipanteConversa" p ON p."conversaId" = m."conversaId" AND p."usuarioId" = ${usuarioId}
    WHERE m."criadaEm" > p."lidaAte"
      AND m."apagadaEm" IS NULL
      AND (m."autorId" IS NULL OR m."autorId" <> ${usuarioId})
      AND m."conversaId" IN (${Prisma.join(conversas.map((c) => c.id))})
    GROUP BY m."conversaId"`;
  const naoLidas = new Map(contagens.map((c) => [c.conversaId, c.n]));
  const mencoes = new Map(contagens.map((c) => [c.conversaId, c.mencoes]));

  return conversas
    .map((c) => {
      // Apagada para mim: o que veio até ali não conta (nem como última mensagem).
      const limpa = c.participantes.find((p) => p.usuario.id === usuarioId)?.limpaAte ?? null;
      const ultima = c.mensagens[0] && (!limpa || c.mensagens[0].criadaEm > limpa) ? c.mensagens[0] : null;
      return { ...c, limpa, ultima };
    })
    .filter((c) => {
      if (mostrarVazias || c.ultima) return true;
      // Apagada por mim e nada novo desde então: fora da lista.
      if (c.limpa) return false;
      // Conversa direta sem nenhuma mensagem só aparece para quem a abriu.
      return c.tipo === 'GRUPO' || c.criadaPorId === usuarioId;
    })
    .map((c) => ({
      id: c.id,
      tipo: c.tipo === 'GRUPO' ? 'GRUPO' : 'DIRETA',
      nome: c.nome,
      criadaPorId: c.criadaPorId,
      participantes: c.participantes.map((p) => ({
        id: p.usuario.id, nome: p.usuario.nome, ativo: p.usuario.ativo, administrador: p.administrador,
      })),
      ultima: c.ultima ? mensagemUI(c.ultima) : null,
      ultimaEm: c.ultimaEm.toISOString(),
      naoLidas: naoLidas.get(c.id) ?? 0,
      mencoes: mencoes.get(c.id) ?? 0,
      souAdministrador: c.participantes.some((p) => p.usuario.id === usuarioId && p.administrador),
    }));
}

export async function idsDosParticipantes(conversaId: string): Promise<string[]> {
  const ps = await prisma.participanteConversa.findMany({ where: { conversaId }, select: { usuarioId: true } });
  return ps.map((p) => p.usuarioId);
}

/**
 * Só vale marcar quem está na conversa: menção a outra pessoa (texto colado,
 * ou alguém que saiu do grupo) vira "@Nome" comum.
 */
export async function soMencoesDaConversa(texto: string, conversaId: string): Promise<string> {
  if (mencionados(texto).length === 0) return texto;
  const membros = new Set(await idsDosParticipantes(conversaId));
  return texto.replace(new RegExp(MARCA_MENCAO.source, 'g'), (tudo, id: string, nome: string) => (membros.has(id) ? tudo : `@${nome}`));
}

/** Grava uma mensagem do sistema ("Fulano entrou no grupo") e avisa todos. */
export async function mensagemDoSistema(conversaId: string, texto: string): Promise<void> {
  const m = await prisma.mensagem.create({
    data: { conversaId, texto, tipo: 'SISTEMA' },
    select: SELECAO_MENSAGEM,
  });
  await prisma.conversa.update({ where: { id: conversaId }, data: { ultimaEm: m.criadaEm } });
  await avisar(await idsDosParticipantes(conversaId), EVENTO_MENSAGEM, { conversaId, mensagem: mensagemUI(m) });
}

/** Avisa que a conversa mudou (membros, nome, apagada): as telas recarregam. */
export async function avisarConversa(usuarioIds: string[], conversaId: string): Promise<void> {
  await avisar(usuarioIds, EVENTO_CONVERSA, { conversaId });
}

/* ── Arquivos e áudios (R2) ─────────────────────────────────────────────── */

const PREFIXO_CHAT = 'chat/';

/**
 * Cada envio fica na pasta da conversa e de quem envia: a mensagem só aceita
 * chaves dessa pasta, então ninguém reaproveita o arquivo de outra conversa.
 */
export function novaChaveChat(conversaId: string, usuarioId: string): string {
  return `${PREFIXO_CHAT}${conversaId}/${usuarioId}/${randomUUID()}`;
}

/**
 * Cópia do arquivo para a pasta de outra conversa (encaminhar). Cada mensagem
 * tem o próprio objeto: apagar a original não leva a cópia junto.
 */
export async function copiarArquivoChat(origem: string, conversaId: string, usuarioId: string): Promise<string> {
  const destino = novaChaveChat(conversaId, usuarioId);
  await copiarNoBucket(origem, destino);
  return destino;
}

export type ArquivoConfirmado = {
  chave: string; nome: string; tipo: string; tamanho: number; duracao: number | null;
};

/**
 * Confere o arquivo que o navegador diz ter subido ao R2. O tamanho vem do
 * bucket, não do cliente.
 */
export async function confirmarArquivoChat(
  entrada: unknown, conversaId: string, usuarioId: string,
): Promise<{ ok: true; valor: ArquivoConfirmado } | { ok: false; erro: string }> {
  if (!entrada || typeof entrada !== 'object') return { ok: false, erro: 'Arquivo inválido.' };
  const { chave, nome, tipo, duracao } = entrada as Record<string, unknown>;
  const pasta = `${PREFIXO_CHAT}${conversaId}/${usuarioId}/`;
  if (typeof chave !== 'string' || !chave.startsWith(pasta) || !/^[0-9a-f-]{36}$/.test(chave.slice(pasta.length))) {
    return { ok: false, erro: 'Arquivo inválido.' };
  }
  if (typeof nome !== 'string' || !nome.trim()) return { ok: false, erro: 'Arquivo sem nome.' };

  let segundos: number | null = null;
  if (duracao !== undefined && duracao !== null) {
    const n = Math.round(Number(duracao));
    if (!Number.isFinite(n) || n < 0 || n > DURACAO_MAXIMA_AUDIO + 5) return { ok: false, erro: 'Duração do áudio inválida.' };
    segundos = n;
  }
  const tipoLimpo = limparTipo(tipo);
  // Só gravação de voz tem duração: um arquivo qualquer não vira "áudio".
  if (segundos !== null && !tipoLimpo.startsWith('audio/')) return { ok: false, erro: 'Áudio inválido.' };

  const tamanho = await tamanhoNoBucket(chave);
  if (tamanho === null) return { ok: false, erro: 'O arquivo não chegou ao armazenamento. Tente enviar de novo.' };
  if (tamanho === 0) return { ok: false, erro: 'O arquivo está vazio.' };
  if (tamanho > TAMANHO_MAXIMO) {
    await apagarDoBucket(chave);
    return { ok: false, erro: `Cada arquivo pode ter no máximo ${TAMANHO_MAXIMO_TEXTO}.` };
  }
  return { ok: true, valor: { chave, nome: limparNome(nome), tipo: tipoLimpo, tamanho, duracao: segundos } };
}

/** Tira do bucket os arquivos de uma conversa que está para ser apagada. */
export async function chavesDaConversa(conversaId: string): Promise<string[]> {
  const ms = await prisma.mensagem.findMany({
    where: { conversaId, arquivoChave: { not: null } },
    select: { arquivoChave: true },
  });
  return ms.map((m) => m.arquivoChave!);
}

/** Apaga do R2 sem travar quem pediu: o que falhar, a limpeza diária pega. */
export async function apagarArquivosChat(chaves: string[]): Promise<void> {
  for (const chave of chaves) {
    await apagarDoBucket(chave).catch((e) => console.error('[chat] R2:', e));
  }
}

/** Folga para não apagar o que acabou de subir e ainda vai virar mensagem. */
const CARENCIA_MS = 24 * 60 * 60 * 1000;
const MAXIMO_POR_LIMPEZA = 300;

/**
 * Remove de chat/ o que nenhuma mensagem usa: envios abandonados e arquivos
 * de conversas apagadas (o banco apaga as mensagens em cascata).
 */
export async function limparOrfaosChat(): Promise<number> {
  const limite = Date.now() - CARENCIA_MS;
  const antigos = (await listarNoBucket(PREFIXO_CHAT))
    .filter((o) => o.modificadoEm.getTime() < limite)
    .map((o) => o.chave);

  const usadas = new Set<string>();
  for (let i = 0; i < antigos.length; i += 1000) {
    const ms = await prisma.mensagem.findMany({
      where: { arquivoChave: { in: antigos.slice(i, i + 1000) } },
      select: { arquivoChave: true },
    });
    for (const m of ms) usadas.add(m.arquivoChave!);
  }
  const orfas = antigos.filter((c) => !usadas.has(c)).slice(0, MAXIMO_POR_LIMPEZA);
  for (const chave of orfas) await apagarDoBucket(chave);
  return orfas.length;
}

/**
 * A conversa direta entre duas pessoas, criada se ainda não existe. Null se a
 * outra pessoa não existe, está inativa ou é a própria.
 */
export async function conversaDiretaCom(eu: string, outro: string): Promise<string | null> {
  if (!outro || outro === eu) return null;
  const existe = await prisma.usuario.findFirst({ where: { id: outro, ativo: true }, select: { id: true } });
  if (!existe) return null;
  const chave = chaveDireta(eu, outro);
  const achada = await prisma.conversa.findUnique({ where: { chaveDireta: chave }, select: { id: true } });
  if (achada) return achada.id;
  try {
    const nova = await prisma.conversa.create({
      data: {
        tipo: 'DIRETA',
        chaveDireta: chave,
        criadaPorId: eu,
        participantes: { create: [{ usuarioId: eu }, { usuarioId: outro }] },
      },
      select: { id: true },
    });
    return nova.id;
  } catch (e) {
    // Os dois abriram a conversa ao mesmo tempo: fica a que chegou primeiro.
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
    return (await prisma.conversa.findUnique({ where: { chaveDireta: chave }, select: { id: true } }))?.id ?? null;
  }
}

/** Depois de gravar uma mensagem: sobe a conversa na lista e marca como lida para quem escreveu. */
export async function registrarNaConversa(conversaId: string, autorId: string, quando: Date) {
  await prisma.$transaction([
    prisma.conversa.update({ where: { id: conversaId }, data: { ultimaEm: quando } }),
    prisma.participanteConversa.update({
      where: { conversaId_usuarioId: { conversaId, usuarioId: autorId } },
      data: { lidaAte: quando },
    }),
  ]);
}

/* ── Tempo real (Pusher) ───────────────────────────────────────────────── */

let cliente: Pusher | null | undefined;

/** Nulo quando o Pusher não está configurado: o chat cai para a conferência periódica. */
export function pusher(): Pusher | null {
  if (cliente !== undefined) return cliente;
  const { PUSHER_APP_ID, PUSHER_KEY, PUSHER_SECRET, PUSHER_CLUSTER } = process.env;
  cliente = PUSHER_APP_ID && PUSHER_KEY && PUSHER_SECRET && PUSHER_CLUSTER
    ? new Pusher({ appId: PUSHER_APP_ID, key: PUSHER_KEY, secret: PUSHER_SECRET, cluster: PUSHER_CLUSTER, useTLS: true })
    : null;
  return cliente;
}

/** O Pusher recusa eventos acima de 10 KB; com folga, mandamos só o aviso. */
const LIMITE_EVENTO = 9000;

/**
 * Manda um evento para o canal de cada pessoa. A mensagem já está gravada
 * quando isto roda: se o Pusher falhar, ninguém perde nada — as telas buscam
 * de novo ao voltar o foco.
 */
export async function avisar(usuarioIds: string[], evento: string, dados: Record<string, unknown>): Promise<void> {
  const p = pusher();
  if (!p || usuarioIds.length === 0) return;
  let corpo = dados;
  if (Buffer.byteLength(JSON.stringify(dados)) > LIMITE_EVENTO && 'mensagem' in dados) {
    const { mensagem: _grande, ...resto } = dados;
    corpo = resto;
  }
  const canais = [...new Set(usuarioIds)].map(canalDoUsuario);
  try {
    // O Pusher aceita até 100 canais por disparo.
    for (let i = 0; i < canais.length; i += 100) {
      await p.trigger(canais.slice(i, i + 100), evento, corpo);
    }
  } catch (e) {
    console.error('[chat] falha ao avisar pelo Pusher:', e);
  }
}
