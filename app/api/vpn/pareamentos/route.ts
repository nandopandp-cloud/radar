import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { acessoVpn, negadoVpn, normalizarCodigo, novoCodigoPareamento, sha256 } from '@/lib/vpn-servidor';

export const dynamic = 'force-dynamic';

/** Gera o código de instalação de uma máquina nova para um colaborador (vale 24 h, uso único). */
export async function POST(req: Request) {
  const a = await acessoVpn();
  if ('erro' in a) return negadoVpn(a);
  const corpo = await req.json().catch(() => null);
  const usuario = typeof corpo?.usuarioId === 'string'
    ? await prisma.usuario.findUnique({ where: { id: corpo.usuarioId }, select: { id: true, nome: true, ativo: true } })
    : null;
  if (!usuario?.ativo) return NextResponse.json({ erro: 'Escolha um colaborador ativo.' }, { status: 400 });
  const codigo = novoCodigoPareamento();
  const expiraEm = new Date(Date.now() + 24 * 3600_000);
  await prisma.vpnPareamento.create({
    data: { codigoHash: sha256(normalizarCodigo(codigo)), usuarioId: usuario.id, criadoPorNome: a.sessao.nome, expiraEm },
  });
  return NextResponse.json({ codigo, expiraEm: expiraEm.toISOString(), usuarioNome: usuario.nome }, { status: 201 });
}
