import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { acessoDeGestor } from '@/lib/documentos-servidor';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** Troca o nível de uma liberação de pasta: { nivel: 'ver' | 'editar' }. */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoDeGestor();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const corpo = await req.json().catch(() => null);
  if (corpo?.nivel !== 'ver' && corpo?.nivel !== 'editar') {
    return NextResponse.json({ erro: 'Nível inválido.' }, { status: 400 });
  }
  const atual = await prisma.compartilhamento.findUnique({ where: { id }, select: { pastaId: true } });
  if (!atual) return NextResponse.json({ erro: 'Liberação não encontrada.' }, { status: 404 });
  if (!atual.pastaId && corpo.nivel === 'editar') {
    return NextResponse.json({ erro: 'Arquivos avulsos só podem ser liberados para ver.' }, { status: 400 });
  }

  await prisma.compartilhamento.update({ where: { id }, data: { nivel: corpo.nivel } });
  return NextResponse.json({ ok: true });
}

/** Retira o acesso. */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoDeGestor();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  await prisma.compartilhamento.deleteMany({ where: { id } });
  return NextResponse.json({ ok: true });
}
