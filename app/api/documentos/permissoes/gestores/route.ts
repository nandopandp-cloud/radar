import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { acessoDeGestor } from '@/lib/documentos-servidor';

export const dynamic = 'force-dynamic';

/**
 * Marca ou desmarca alguém como gestor de documentos: { usuarioId, gestor }.
 * Ninguém tira a própria marcação — assim a área nunca fica sem gestor por
 * engano; outro gestor precisa fazer isso.
 */
export async function PUT(req: Request) {
  const check = await acessoDeGestor();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const corpo = await req.json().catch(() => null);
  const usuarioId = typeof corpo?.usuarioId === 'string' ? corpo.usuarioId : '';
  const gestor = corpo?.gestor === true;

  if (usuarioId === check.sessao.sub && !gestor) {
    return NextResponse.json(
      { erro: 'Você não pode tirar a sua própria marcação de gestor. Peça a outro gestor.' },
      { status: 400 },
    );
  }
  const alvo = await prisma.usuario.findFirst({ where: { id: usuarioId, ativo: true }, select: { id: true } });
  if (!alvo) return NextResponse.json({ erro: 'Pessoa não encontrada.' }, { status: 404 });

  await prisma.usuario.update({ where: { id: usuarioId }, data: { gestorDocumentos: gestor } });
  return NextResponse.json({ ok: true });
}
