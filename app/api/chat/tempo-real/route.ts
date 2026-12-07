import { NextResponse } from 'next/server';
import { negado, pusher, sessaoDoChat } from '@/lib/chat-servidor';
import { CANAL_PRESENCA, canalDoUsuario } from '@/lib/chat';

export const dynamic = 'force-dynamic';

/**
 * Autoriza o navegador a escutar um canal do Pusher. Cada pessoa só escuta o
 * próprio canal privado — é por ele que chegam as mensagens das conversas em
 * que ela está — e o canal de presença da equipe, que diz quem está conectado.
 */
export async function POST(req: Request) {
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const p = pusher();
  if (!p) return NextResponse.json({ erro: 'Tempo real não configurado.' }, { status: 503 });

  const form = new URLSearchParams(await req.text());
  const socketId = form.get('socket_id') ?? '';
  const canal = form.get('channel_name') ?? '';
  if (socketId && canal === CANAL_PRESENCA) {
    // Só o id: nome e foto a tela já tem; o status vem de /api/chat/status.
    return NextResponse.json(p.authorizeChannel(socketId, canal, { user_id: check.sessao.sub }));
  }
  if (!socketId || canal !== canalDoUsuario(check.sessao.sub)) {
    return NextResponse.json({ erro: 'Canal não permitido.' }, { status: 403 });
  }
  return NextResponse.json(p.authorizeChannel(socketId, canal));
}
