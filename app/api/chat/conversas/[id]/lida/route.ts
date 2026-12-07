import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { avisar, CONVERSA_NAO_ENCONTRADA, negado, participacao, sessaoDoChat } from '@/lib/chat-servidor';
import { EVENTO_LIDA } from '@/lib/chat';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** Marca a conversa como lida até agora. As outras abas da pessoa zeram o contador. */
export async function POST(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  if (!(await participacao(id, check.sessao.sub))) return negado(CONVERSA_NAO_ENCONTRADA);

  await prisma.participanteConversa.update({
    where: { conversaId_usuarioId: { conversaId: id, usuarioId: check.sessao.sub } },
    data: { lidaAte: new Date() },
  });
  await avisar([check.sessao.sub], EVENTO_LIDA, { conversaId: id });
  return NextResponse.json({ ok: true });
}
