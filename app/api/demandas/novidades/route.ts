import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { sessaoAtual } from '@/lib/auth';
import { escopoDaLista } from '@/lib/demandas-lista';
import type { MotivoNovidade, NovidadeUI } from '@/lib/novidades';

export const dynamic = 'force-dynamic';

/**
 * As demandas novas para quem pede (ainda não abertas). Só as que a pessoa
 * ainda enxerga: se a demanda foi passada adiante de novo, o selo some sozinho.
 * Resposta pequena — a tela consulta ao abrir e ao voltar para a aba.
 */
export async function GET() {
  const sessao = await sessaoAtual();
  if (!sessao) return NextResponse.json({ erro: 'Não autenticado.' }, { status: 401 });
  // Entrando na conta de alguém por link de acesso, o selo é dela — não se mexe.
  const linhas = await prisma.novidadeDemanda.findMany({
    where: { usuarioId: sessao.sub, demanda: escopoDaLista(sessao, null).where },
    select: { demandaId: true, motivo: true, porNome: true, criadoEm: true },
    orderBy: { criadoEm: 'desc' },
    take: 200,
  });
  const lista: NovidadeUI[] = linhas.map((l) => ({
    demandaId: l.demandaId,
    motivo: (['nova', 'passada', 'colaboracao'].includes(l.motivo) ? l.motivo : 'nova') as MotivoNovidade,
    porNome: l.porNome,
    criadoEm: l.criadoEm.toISOString(),
  }));
  return NextResponse.json(lista, { headers: { 'cache-control': 'private, no-store' } });
}
