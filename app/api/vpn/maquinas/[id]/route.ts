import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { acessoVpn, negadoVpn } from '@/lib/vpn-servidor';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/** Desativar ({ ativa: false }) faz o token da máquina deixar de valer; trocar o dono ({ usuarioId }). */
export async function PATCH(req: Request, { params }: Ctx) {
  const a = await acessoVpn();
  if ('erro' in a) return negadoVpn(a);
  const { id } = await params;
  const corpo = await req.json().catch(() => null);
  const dados: { ativa?: boolean; usuarioId?: string; nome?: string } = {};
  if (typeof corpo?.ativa === 'boolean') dados.ativa = corpo.ativa;
  if (typeof corpo?.nome === 'string' && corpo.nome.trim()) dados.nome = corpo.nome.trim().slice(0, 80);
  if (typeof corpo?.usuarioId === 'string') {
    const u = await prisma.usuario.findUnique({ where: { id: corpo.usuarioId }, select: { ativo: true } });
    if (!u?.ativo) return NextResponse.json({ erro: 'Colaborador inválido.' }, { status: 400 });
    dados.usuarioId = corpo.usuarioId;
  }
  const r = await prisma.vpnMaquina.updateMany({ where: { id }, data: dados });
  if (r.count === 0) return NextResponse.json({ erro: 'Máquina não encontrada.' }, { status: 404 });
  return NextResponse.json({ ok: true });
}

/** Tira a máquina do painel de vez (com o histórico dela). O agente que restar nela para de valer. */
export async function DELETE(_req: Request, { params }: Ctx) {
  const a = await acessoVpn();
  if ('erro' in a) return negadoVpn(a);
  const { id } = await params;
  await prisma.vpnMaquina.deleteMany({ where: { id } });
  return NextResponse.json({ ok: true });
}
