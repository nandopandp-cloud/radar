import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { acessoVpn, negadoVpn } from '@/lib/vpn-servidor';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export async function DELETE(_req: Request, { params }: Ctx) {
  const a = await acessoVpn();
  if ('erro' in a) return negadoVpn(a);
  const { id } = await params;
  await prisma.vpnRegra.deleteMany({ where: { id } });
  return NextResponse.json({ ok: true });
}
