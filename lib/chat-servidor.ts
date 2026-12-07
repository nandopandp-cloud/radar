import Pusher from 'pusher';
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { sessaoAtual, type Sessao } from '@/lib/auth';
import {
  canalDoUsuario, EVENTO_CONVERSA, EVENTO_MENSAGEM,
  type ConversaUI, type MensagemUI,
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
    select: { administrador: true, conversa: { select: { id: true, tipo: true, nome: true } } },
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
  autor: { select: { nome: true } },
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
  };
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
        select: { administrador: true, usuario: { select: { id: true, nome: true, ativo: true } } },
      },
      mensagens: { orderBy: { criadaEm: 'desc' }, take: 1, select: SELECAO_MENSAGEM },
    },
  });
  if (conversas.length === 0) return [];

  const contagens = await prisma.$queryRaw<{ conversaId: string; n: number }[]>`
    SELECT m."conversaId", count(*)::int AS n
    FROM "Mensagem" m
    JOIN "ParticipanteConversa" p ON p."conversaId" = m."conversaId" AND p."usuarioId" = ${usuarioId}
    WHERE m."criadaEm" > p."lidaAte"
      AND m."apagadaEm" IS NULL
      AND (m."autorId" IS NULL OR m."autorId" <> ${usuarioId})
      AND m."conversaId" IN (${Prisma.join(conversas.map((c) => c.id))})
    GROUP BY m."conversaId"`;
  const naoLidas = new Map(contagens.map((c) => [c.conversaId, c.n]));

  return conversas
    // Conversa direta sem nenhuma mensagem só aparece para quem a abriu.
    .filter((c) => mostrarVazias || c.tipo === 'GRUPO' || c.mensagens.length > 0 || c.criadaPorId === usuarioId)
    .map((c) => ({
      id: c.id,
      tipo: c.tipo === 'GRUPO' ? 'GRUPO' : 'DIRETA',
      nome: c.nome,
      criadaPorId: c.criadaPorId,
      participantes: c.participantes.map((p) => ({
        id: p.usuario.id, nome: p.usuario.nome, ativo: p.usuario.ativo, administrador: p.administrador,
      })),
      ultima: c.mensagens[0] ? mensagemUI(c.mensagens[0]) : null,
      ultimaEm: c.ultimaEm.toISOString(),
      naoLidas: naoLidas.get(c.id) ?? 0,
      souAdministrador: c.participantes.some((p) => p.usuario.id === usuarioId && p.administrador),
    }));
}

export async function idsDosParticipantes(conversaId: string): Promise<string[]> {
  const ps = await prisma.participanteConversa.findMany({ where: { conversaId }, select: { usuarioId: true } });
  return ps.map((p) => p.usuarioId);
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
