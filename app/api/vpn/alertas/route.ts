import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { acessoVpn, negadoVpn } from '@/lib/vpn-servidor';

export const dynamic = 'force-dynamic';

/** Marca alertas como vistos ({ ids } ou { todos: true }). */
export async function POST(req: Request) {
  const a = await acessoVpn();
  if ('erro' in a) return negadoVpn(a);
  const corpo = await req.json().catch(() => null);
  const ids: string[] = Array.isArray(corpo?.ids) ? corpo.ids.filter((x: unknown): x is string => typeof x === 'string').slice(0, 500) : [];
  if (!corpo?.todos && ids.length === 0) return NextResponse.json({ erro: 'Nada para marcar.' }, { status: 400 });
  const r = await prisma.vpnEvento.updateMany({
    where: { alerta: true, vistoEm: null, ...(corpo?.todos ? {} : { id: { in: ids } }) },
    data: { vistoEm: new Date() },
  });
  return NextResponse.json({ marcados: r.count });
}
