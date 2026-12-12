import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { acessoADemanda } from '@/lib/acesso';
import { ehReacao } from '@/lib/chat';
import { agruparReacoes, SELECAO_REACOES } from '@/lib/reacoes-comentario';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ comentarioId: string }> };

/**
 * Reage a um comentário: `{ emoji: '👍' }` põe (ou troca) a reação de quem
 * pede; `{ emoji: null }` tira. Uma reação por pessoa, como no chat. Pode
 * reagir quem enxerga a demanda — inclusive quem só foi mencionado nela.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { comentarioId } = await params;
  const corpo = await req.json().catch(() => null);
  const emoji = corpo?.emoji ?? null;
  if (emoji !== null && !ehReacao(emoji)) {
    return NextResponse.json({ erro: 'Reação inválida.' }, { status: 400 });
  }

  const comentario = await prisma.comentario.findUnique({ where: { id: comentarioId }, select: { demandaId: true } });
  if (!comentario) return NextResponse.json({ erro: 'Comentário não encontrado.' }, { status: 404 });
  const check = await acessoADemanda(comentario.demandaId);
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });
  // Entrando na conta de outra pessoa por link de acesso, não se reage por ela.
  if (check.sessao.personificadoPor) {
    return NextResponse.json({ erro: 'Reações ficam fechadas no acesso pela conta de outra pessoa.' }, { status: 403 });
  }
  const usuarioId = check.sessao.sub;

  if (emoji === null) {
    await prisma.reacaoComentario.deleteMany({ where: { comentarioId, usuarioId } });
  } else {
    await prisma.reacaoComentario.upsert({
      where: { comentarioId_usuarioId: { comentarioId, usuarioId } },
      create: { comentarioId, usuarioId, emoji },
      update: { emoji, criadaEm: new Date() },
    });
  }
  const linhas = await prisma.reacaoComentario.findMany({ where: { comentarioId }, ...SELECAO_REACOES });
  return NextResponse.json({ reacoes: agruparReacoes(linhas) });
}
