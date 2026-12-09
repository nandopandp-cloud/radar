import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { acessoVpn, negadoVpn } from '@/lib/vpn-servidor';

export const dynamic = 'force-dynamic';

/** Libera alguém para passar do horário até `ate` (sem pedido). */
export async function POST(req: Request) {
  const a = await acessoVpn();
  if ('erro' in a) return negadoVpn(a);
  const corpo = await req.json().catch(() => null);
  const ate = typeof corpo?.ate === 'string' ? new Date(corpo.ate) : null;
  if (!ate || Number.isNaN(ate.getTime()) || ate.getTime() <= Date.now()) {
    return NextResponse.json({ erro: 'Escolha um horário no futuro.' }, { status: 400 });
  }
  if (ate.getTime() - Date.now() > 3 * 86400_000) return NextResponse.json({ erro: 'Libere no máximo 3 dias de uma vez.' }, { status: 400 });
  const u = typeof corpo?.usuarioId === 'string' ? await prisma.usuario.findUnique({ where: { id: corpo.usuarioId }, select: { ativo: true } }) : null;
  if (!u?.ativo) return NextResponse.json({ erro: 'Colaborador inválido.' }, { status: 400 });
  await prisma.vpnLiberacaoHorario.create({ data: { usuarioId: corpo.usuarioId, ate, criadoPorNome: a.sessao.nome } });
  return NextResponse.json({ ok: true }, { status: 201 });
}

/** Encerra a liberação de alguém agora (?usuarioId=): a regra do horário volta a valer. */
export async function DELETE(req: Request) {
  const a = await acessoVpn();
  if ('erro' in a) return negadoVpn(a);
  const usuarioId = new URL(req.url).searchParams.get('usuarioId');
  if (!usuarioId) return NextResponse.json({ erro: 'Informe o colaborador.' }, { status: 400 });
  await prisma.vpnLiberacaoHorario.updateMany({ where: { usuarioId, ate: { gt: new Date() } }, data: { ate: new Date() } });
  return NextResponse.json({ ok: true });
}
