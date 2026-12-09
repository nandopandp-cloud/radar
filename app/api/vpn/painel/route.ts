import { NextResponse } from 'next/server';
import { acessoVpn, negadoVpn, painelVpn } from '@/lib/vpn-servidor';

export const dynamic = 'force-dynamic';

/** Tudo o que o módulo VPN mostra de uma vez: máquinas, perfis, regras, pedidos e alertas. */
export async function GET() {
  const a = await acessoVpn();
  if ('erro' in a) return negadoVpn(a);
  return NextResponse.json(await painelVpn(), { headers: { 'cache-control': 'private, no-store' } });
}
