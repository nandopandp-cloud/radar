import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { avisarConversa, CONVERSA_NAO_ENCONTRADA, negado, participacao, sessaoDoChat } from '@/lib/chat-servidor';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * "Apagar conversa" só para quem pede: o histórico até agora some para ela e a
 * conversa sai da lista. Os outros continuam vendo tudo. Se chegar mensagem
 * nova, a conversa volta — só com o que veio depois.
 */
export async function POST(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const eu = check.sessao.sub;
  if (!(await participacao(id, eu))) return negado(CONVERSA_NAO_ENCONTRADA);

  const agora = new Date();
  await prisma.participanteConversa.update({
    where: { conversaId_usuarioId: { conversaId: id, usuarioId: eu } },
    data: { limpaAte: agora, lidaAte: agora },
  });
  // As outras abas da mesma pessoa também tiram a conversa da lista.
  await avisarConversa([eu], id);
  return NextResponse.json({ ok: true });
}
