import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { acessoVpn, eventoUI, negadoVpn, SELECAO_EVENTO } from '@/lib/vpn-servidor';

export const dynamic = 'force-dynamic';

/** Registro de uso de um período (?de=AAAA-MM-DD&ate=AAAA-MM-DD, horário de Brasília), opcionalmente de uma pessoa (?usuarioId=). */
export async function GET(req: Request) {
  const a = await acessoVpn();
  if ('erro' in a) return negadoVpn(a);
  const p = new URL(req.url).searchParams;
  const dia = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  const de = new Date(`${dia(p.get('de')) ?? hoje}T00:00:00-03:00`);
  const ate = new Date(`${dia(p.get('ate')) ?? dia(p.get('de')) ?? hoje}T23:59:59.999-03:00`);
  if (ate.getTime() - de.getTime() > 62 * 86400_000) return NextResponse.json({ erro: 'Escolha um período de até 2 meses.' }, { status: 400 });
  const usuarioId = p.get('usuarioId');
  const eventos = await prisma.vpnEvento.findMany({
    where: { em: { gte: de, lte: ate }, ...(usuarioId ? { usuarioId } : {}) },
    orderBy: { em: 'asc' },
    take: 5000,
    select: SELECAO_EVENTO,
  });
  return NextResponse.json(eventos.map(eventoUI), { headers: { 'cache-control': 'private, no-store' } });
}
