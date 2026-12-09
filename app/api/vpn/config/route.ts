import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { acessoVpn, ehHorario, negadoVpn } from '@/lib/vpn-servidor';

export const dynamic = 'force-dynamic';

/** Horário permitido (Brasília) e os segundos até desligar quem religar fora dele. */
export async function PATCH(req: Request) {
  const a = await acessoVpn();
  if ('erro' in a) return negadoVpn(a);
  const corpo = await req.json().catch(() => null);
  const dados: { inicio?: string; fim?: string; segundosReligar?: number } = {};
  if ('inicio' in (corpo ?? {})) { if (!ehHorario(corpo.inicio)) return NextResponse.json({ erro: 'Horário de início inválido.' }, { status: 400 }); dados.inicio = corpo.inicio; }
  if ('fim' in (corpo ?? {})) { if (!ehHorario(corpo.fim)) return NextResponse.json({ erro: 'Horário de desligamento inválido.' }, { status: 400 }); dados.fim = corpo.fim; }
  if ('segundosReligar' in (corpo ?? {})) {
    const s = Number(corpo.segundosReligar);
    if (!Number.isInteger(s) || s < 10 || s > 600) return NextResponse.json({ erro: 'Use de 10 a 600 segundos.' }, { status: 400 });
    dados.segundosReligar = s;
  }
  const inicio = dados.inicio, fim = dados.fim;
  if (inicio && fim && inicio >= fim) return NextResponse.json({ erro: 'O início precisa ser antes do desligamento.' }, { status: 400 });
  await prisma.vpnConfig.upsert({ where: { id: 'geral' }, create: { id: 'geral', ...dados }, update: dados });
  return NextResponse.json({ ok: true });
}
