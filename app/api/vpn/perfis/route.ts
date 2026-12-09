import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { IDS_CATEGORIAS } from '@/lib/vpn-categorias';
import { acessoVpn, dadosDoPerfil, negadoVpn } from '@/lib/vpn-servidor';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const a = await acessoVpn();
  if ('erro' in a) return negadoVpn(a);
  const dados = dadosDoPerfil(await req.json().catch(() => null));
  if ('erro' in dados) return NextResponse.json(dados, { status: 400 });
  if (!dados.nome) return NextResponse.json({ erro: 'Dê um nome ao perfil.' }, { status: 400 });
  const p = await prisma.vpnPerfil.create({ data: { nome: dados.nome, descricao: dados.descricao ?? null, categorias: dados.categorias ?? IDS_CATEGORIAS } });
  return NextResponse.json({ id: p.id }, { status: 201 });
}
