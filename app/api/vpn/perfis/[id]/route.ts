import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { acessoVpn, dadosDoPerfil, negadoVpn } from '@/lib/vpn-servidor';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/** Nome, descrição, categorias bloqueadas; { padrao: true } faz deste o perfil de quem não tem um escolhido. */
export async function PATCH(req: Request, { params }: Ctx) {
  const a = await acessoVpn();
  if ('erro' in a) return negadoVpn(a);
  const { id } = await params;
  const corpo = await req.json().catch(() => null);
  const dados = dadosDoPerfil(corpo);
  if ('erro' in dados) return NextResponse.json(dados, { status: 400 });
  const existe = await prisma.vpnPerfil.findUnique({ where: { id }, select: { id: true } });
  if (!existe) return NextResponse.json({ erro: 'Perfil não encontrado.' }, { status: 404 });
  await prisma.$transaction(async (tx) => {
    if (corpo?.padrao === true) await tx.vpnPerfil.updateMany({ where: { padrao: true }, data: { padrao: false } });
    await tx.vpnPerfil.update({ where: { id }, data: { ...dados, ...(corpo?.padrao === true ? { padrao: true } : {}) } });
  });
  return NextResponse.json({ ok: true });
}

/** Apagar: quem estava nele volta para o perfil padrão. O padrão não se apaga. */
export async function DELETE(_req: Request, { params }: Ctx) {
  const a = await acessoVpn();
  if ('erro' in a) return negadoVpn(a);
  const { id } = await params;
  const p = await prisma.vpnPerfil.findUnique({ where: { id }, select: { padrao: true } });
  if (!p) return NextResponse.json({ ok: true });
  if (p.padrao) return NextResponse.json({ erro: 'O perfil padrão não pode ser apagado. Escolha outro como padrão antes.' }, { status: 409 });
  await prisma.vpnPerfil.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
