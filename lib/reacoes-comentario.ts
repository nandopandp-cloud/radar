import type { ReacaoUI } from '@/lib/chat';

/** As reações de um comentário, para o select do Prisma (na ordem em que reagiram). */
export const SELECAO_REACOES = {
  select: { emoji: true, usuario: { select: { id: true, nome: true } } },
  orderBy: { criadaEm: 'asc' as const },
};

/** Junta as reações por emoji, na ordem em que cada emoji apareceu (o formato da tela, igual ao do chat). */
export function agruparReacoes(linhas: { emoji: string; usuario: { id: string; nome: string } }[]): ReacaoUI[] {
  const grupos: ReacaoUI[] = [];
  for (const l of linhas) {
    const g = grupos.find((x) => x.emoji === l.emoji);
    if (g) g.pessoas.push(l.usuario);
    else grupos.push({ emoji: l.emoji, pessoas: [l.usuario] });
  }
  return grupos;
}

/** Comentário com as reações já agrupadas. */
export function comReacoes<T extends { reacoes: { emoji: string; usuario: { id: string; nome: string } }[] }>(c: T) {
  return { ...c, reacoes: agruparReacoes(c.reacoes) };
}
