import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { acessoVpn, negadoVpn } from '@/lib/vpn-servidor';

export const dynamic = 'force-dynamic';

/** Para o selo da barra lateral: pedidos esperando resposta e alertas não vistos (poucos bytes). */
export async function GET() {
  const a = await acessoVpn();
  if ('erro' in a) return negadoVpn(a);
  const [pedidos, alertas] = await Promise.all([
    prisma.vpnPedido.count({ where: { status: 'pendente' } }),
    prisma.vpnEvento.count({ where: { alerta: true, vistoEm: null } }),
  ]);
  return NextResponse.json({ pedidos, alertas }, { headers: { 'cache-control': 'private, no-store' } });
}
