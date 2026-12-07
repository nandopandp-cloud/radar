import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { negado, pusher, sessaoDoChat } from '@/lib/chat-servidor';
import { CANAL_PRESENCA, EVENTO_STATUS, ehStatusChat, type StatusChat } from '@/lib/chat';

export const dynamic = 'force-dynamic';

/** O status escolhido por cada pessoa ativa. Quem está conectado vem do Pusher, não daqui. */
export async function GET() {
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const usuarios = await prisma.usuario.findMany({
    where: { ativo: true },
    select: { id: true, statusChat: true },
  });
  const status: Record<string, StatusChat> = {};
  for (const u of usuarios) {
    status[u.id] = ehStatusChat(u.statusChat) ? u.statusChat : 'DISPONIVEL';
  }
  return NextResponse.json({ status });
}

/** Troca o próprio status e avisa a equipe na hora. */
export async function POST(req: Request) {
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const corpo = await req.json().catch(() => null);
  if (!ehStatusChat(corpo?.status)) {
    return NextResponse.json({ erro: 'Status inválido.' }, { status: 400 });
  }
  await prisma.usuario.update({ where: { id: check.sessao.sub }, data: { statusChat: corpo.status } });
  try {
    await pusher()?.trigger(CANAL_PRESENCA, EVENTO_STATUS, { id: check.sessao.sub, status: corpo.status });
  } catch (e) {
    console.error('[chat] falha ao avisar o status pelo Pusher:', e);
  }
  return NextResponse.json({ status: corpo.status });
}
