import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { sessaoAtual } from '@/lib/auth';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** A pessoa abriu a demanda: ela deixa de ser novidade (só para ela). */
export async function POST(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const sessao = await sessaoAtual();
  if (!sessao) return NextResponse.json({ erro: 'Não autenticado.' }, { status: 401 });
  // Admin olhando a conta de alguém por link de acesso não "lê" por ela.
  if (sessao.personificadoPor) return NextResponse.json({ ok: true, ignorado: true });
  await prisma.novidadeDemanda.deleteMany({ where: { demandaId: id, usuarioId: sessao.sub } });
  return NextResponse.json({ ok: true });
}
