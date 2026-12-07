import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  avisar, idsDosParticipantes, mensagemUI, negado, participacao, SELECAO_MENSAGEM, sessaoDoChat,
} from '@/lib/chat-servidor';
import { EVENTO_MENSAGEM, ehReacao } from '@/lib/chat';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * Reage a uma mensagem: `{ emoji: '👍' }` põe (ou troca) a reação de quem
 * pede; `{ emoji: null }` tira. Uma reação por pessoa em cada mensagem.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const usuarioId = check.sessao.sub;

  const corpo = await req.json().catch(() => null);
  const emoji = corpo?.emoji ?? null;
  if (emoji !== null && !ehReacao(emoji)) {
    return NextResponse.json({ erro: 'Reação inválida.' }, { status: 400 });
  }

  const m = await prisma.mensagem.findUnique({
    where: { id },
    select: { conversaId: true, tipo: true, apagadaEm: true },
  });
  // Quem não está na conversa nem fica sabendo que a mensagem existe.
  if (!m || !(await participacao(m.conversaId, usuarioId))) {
    return NextResponse.json({ erro: 'Mensagem não encontrada.' }, { status: 404 });
  }
  if (m.tipo !== 'TEXTO' || m.apagadaEm) {
    return NextResponse.json({ erro: 'Não dá para reagir a esta mensagem.' }, { status: 409 });
  }

  if (emoji === null) {
    await prisma.reacaoMensagem.deleteMany({ where: { mensagemId: id, usuarioId } });
  } else {
    await prisma.reacaoMensagem.upsert({
      where: { mensagemId_usuarioId: { mensagemId: id, usuarioId } },
      create: { mensagemId: id, usuarioId, emoji },
      update: { emoji, criadaEm: new Date() },
    });
  }

  const atual = await prisma.mensagem.findUnique({ where: { id }, select: SELECAO_MENSAGEM });
  if (!atual) return NextResponse.json({ erro: 'Mensagem não encontrada.' }, { status: 404 });
  const ui = mensagemUI(atual);
  await avisar(await idsDosParticipantes(m.conversaId), EVENTO_MENSAGEM, { conversaId: m.conversaId, mensagem: ui });
  return NextResponse.json(ui);
}
