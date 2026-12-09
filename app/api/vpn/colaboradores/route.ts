import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { acessoVpn, negadoVpn } from '@/lib/vpn-servidor';

export const dynamic = 'force-dynamic';

/** Muda o perfil de acesso de um ou de vários colaboradores de uma vez ({ usuarioIds, perfilId }). */
export async function PATCH(req: Request) {
  const a = await acessoVpn();
  if ('erro' in a) return negadoVpn(a);
  const corpo = await req.json().catch(() => null);
  const ids: string[] = Array.isArray(corpo?.usuarioIds) ? corpo.usuarioIds.filter((x: unknown): x is string => typeof x === 'string').slice(0, 200) : [];
  const perfil = typeof corpo?.perfilId === 'string'
    ? await prisma.vpnPerfil.findUnique({ where: { id: corpo.perfilId }, select: { id: true, padrao: true } })
    : null;
  if (ids.length === 0 || !perfil) return NextResponse.json({ erro: 'Escolha as pessoas e o perfil.' }, { status: 400 });
  // Quem fica no padrão guarda nulo: se o padrão mudar, vai junto.
  const r = await prisma.usuario.updateMany({ where: { id: { in: ids } }, data: { vpnPerfilId: perfil.padrao ? null : perfil.id } });
  return NextResponse.json({ alterados: r.count });
}
