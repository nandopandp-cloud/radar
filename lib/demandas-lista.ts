import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { SELECAO_COLABORADORES } from '@/lib/acesso';
import type { Sessao } from '@/lib/auth';

/**
 * A lista de demandas por diferença. A lista inteira passa de 500 KB saindo
 * do banco (o admin vê todas, inclusive as concluídas há meses) e era baixada
 * a cada abertura do Radar e depois de cada alteração. O navegador guarda a
 * lista e manda a marca dela (?desde=); volta só o que mudou.
 *
 * A marca resume, em poucos bytes, tudo o que a lista mostra:
 * - t: a alteração mais recente entre as demandas visíveis;
 * - ids: quais demandas a pessoa vê (mudam também por menção ou colaboração,
 *   sem a demanda em si ser alterada);
 * - com / col: comentários e colaboradores (não mexem em atualizadoEm da
 *   demanda — e não devem: a gamificação conta as concluídas por essa data);
 * - rec: as regras de recorrência e quais demandas apontam para cada uma;
 * - usu: nome, e-mail e equipe das pessoas (vão junto como autor).
 */
export type MarcaLista = { t: string; ids: string; com: string; col: string; rec: string; usu: string };

export const INCLUDE_LISTA = {
  autor: { select: { id: true, nome: true, email: true, equipe: true } },
  recorrencia: {
    select: { id: true, frequencia: true, intervalo: true, diaDoMes: true, diasSemana: true, apenasDiasUteis: true, inicio: true, ativa: true },
  },
  _count: { select: { comentarios: true } },
  colaboradores: SELECAO_COLABORADORES,
} satisfies Prisma.DemandaInclude;

export const ORDEM_LISTA = [{ prazo: 'asc' }, { criadoEm: 'asc' }] satisfies Prisma.DemandaOrderByWithRelationInput[];

/**
 * Quem vê o quê. É a regra de segurança: analista nunca escapa do próprio id —
 * exceto pelas demandas em que foi mencionado, que o convidam explicitamente.
 * É o mesmo recorte de lib/acesso.ts; as regras precisam andar juntas, senão o
 * e-mail de menção abre uma demanda que a lista não mostra. A versão em SQL
 * (para a marca) é a mesma regra, escrita para o banco.
 */
export function escopoDaLista(sessao: Sessao, autorFiltro: string | null) {
  if (sessao.perfil === 'ADMIN') {
    if (!autorFiltro || autorFiltro === 'TODOS') return { where: {}, sql: Prisma.sql`TRUE` };
    return {
      where: { OR: [{ autorId: autorFiltro }, { colaboradores: { some: { usuarioId: autorFiltro } } }] },
      sql: Prisma.sql`(d."autorId" = ${autorFiltro}
        OR EXISTS (SELECT 1 FROM "Colaborador" c WHERE c."demandaId" = d.id AND c."usuarioId" = ${autorFiltro}))`,
    };
  }
  const eu = sessao.sub;
  return {
    where: {
      OR: [
        { autorId: eu },
        { colaboradores: { some: { usuarioId: eu } } },
        { comentarios: { some: { mencoes: { some: { usuarioId: eu } } } } },
      ],
    } satisfies Prisma.DemandaWhereInput,
    sql: Prisma.sql`(d."autorId" = ${eu}
      OR EXISTS (SELECT 1 FROM "Colaborador" c WHERE c."demandaId" = d.id AND c."usuarioId" = ${eu})
      OR EXISTS (SELECT 1 FROM "Comentario" cm JOIN "Mencao" m ON m."comentarioId" = cm.id
                  WHERE cm."demandaId" = d.id AND m."usuarioId" = ${eu}))`,
  };
}

export async function marcaDaLista(sql: Prisma.Sql): Promise<MarcaLista> {
  const [l] = await prisma.$queryRaw<{ t: Date | null; ids: string; com: string; col: string; rec: string; usu: string }[]>`
    WITH v AS (SELECT d.id, d."atualizadoEm", d."recorrenciaId" FROM "Demanda" d WHERE ${sql})
    SELECT
      (SELECT max("atualizadoEm") FROM v) AS t,
      (SELECT count(*) || ':' || coalesce(sum(hashtext(id)), 0) FROM v) AS ids,
      (SELECT count(*) || ':' || coalesce(sum(hashtext("demandaId")), 0)
         FROM "Comentario" WHERE "demandaId" IN (SELECT id FROM v)) AS com,
      (SELECT count(*) || ':' || coalesce(sum(hashtext("demandaId" || "usuarioId")), 0)
         FROM "Colaborador" WHERE "demandaId" IN (SELECT id FROM v)) AS col,
      (SELECT count(*) || ':' || coalesce(max("atualizadoEm")::text, '') FROM "Recorrencia")
        || ':' || (SELECT coalesce(sum(hashtext(id || coalesce("recorrenciaId", ''))), 0) FROM v) AS rec,
      (SELECT count(*) || ':' || coalesce(sum(hashtext(id || nome || email || coalesce(equipe, ''))), 0)
         FROM "Usuario") AS usu`;
  return { t: l.t ? l.t.toISOString() : '', ids: l.ids, com: l.com, col: l.col, rec: l.rec, usu: l.usu };
}

export function mesmaMarca(a: MarcaLista, b: MarcaLista) {
  return a.t === b.t && a.ids === b.ids && a.com === b.com && a.col === b.col && a.rec === b.rec && a.usu === b.usu;
}

/** A marca que o navegador mandou (base64url de JSON); null se não veio ou não serve. */
export function lerMarcaLista(v: string | null): MarcaLista | null {
  if (!v || v.length > 2000) return null;
  try {
    const m = JSON.parse(Buffer.from(v, 'base64url').toString('utf8'));
    if (['t', 'ids', 'com', 'col', 'rec', 'usu'].some((k) => typeof m?.[k] !== 'string')) return null;
    if (m.t && Number.isNaN(Date.parse(m.t))) return null;
    return m as MarcaLista;
  } catch {
    return null;
  }
}

/**
 * O que mudou desde a marca da cópia. Null quando o melhor é mandar a lista
 * inteira (cópia sem data, ou mudou o nome/equipe de alguém — vai em todas).
 */
export async function mudancasNaLista(
  escopo: { where: Prisma.DemandaWhereInput; sql: Prisma.Sql },
  desde: MarcaLista,
  agora: MarcaLista,
) {
  if (!desde.t || desde.usu !== agora.usu) return null;
  const { where, sql } = escopo;
  const [demandas, ids, comentarios, colaboradores, recorrencias] = await Promise.all([
    // Alteradas desde a cópia (a da própria data vem de novo: é barato e evita perder empate).
    prisma.demanda.findMany({
      where: { AND: [where, { atualizadoEm: { gte: new Date(desde.t) } }] },
      include: INCLUDE_LISTA,
      orderBy: ORDEM_LISTA,
    }),
    // Entrou ou saiu demanda da lista: os ids que ela vê (as que faltam, o navegador pede).
    desde.ids !== agora.ids
      ? prisma.$queryRaw<{ id: string }[]>`SELECT d.id FROM "Demanda" d WHERE ${sql}`.then((l) => l.map((x) => x.id))
      : Promise.resolve(null),
    desde.com !== agora.com
      ? prisma.$queryRaw<{ id: string; n: number }[]>`
          SELECT cm."demandaId" AS id, count(*)::int AS n FROM "Comentario" cm
           WHERE cm."demandaId" IN (SELECT d.id FROM "Demanda" d WHERE ${sql})
           GROUP BY cm."demandaId"`.then((l) => l.map((x) => [x.id, x.n] as [string, number]))
      : Promise.resolve(null),
    desde.col !== agora.col
      ? prisma.colaborador.findMany({
        where: { demanda: where },
        select: { demandaId: true, usuario: { select: { id: true, nome: true } } },
        orderBy: SELECAO_COLABORADORES.orderBy,
      })
      : Promise.resolve(null),
    desde.rec !== agora.rec
      ? Promise.all([
        prisma.recorrencia.findMany({ select: INCLUDE_LISTA.recorrencia.select }),
        prisma.$queryRaw<{ id: string; r: string }[]>`
          SELECT d.id, d."recorrenciaId" AS r FROM "Demanda" d WHERE ${sql} AND d."recorrenciaId" IS NOT NULL`,
      ])
      : Promise.resolve(null),
  ]);

  const porDemanda = new Map<string, { usuario: { id: string; nome: string } }[]>();
  for (const c of colaboradores ?? []) {
    const lista = porDemanda.get(c.demandaId) ?? [];
    lista.push({ usuario: c.usuario });
    porDemanda.set(c.demandaId, lista);
  }
  return {
    demandas,
    ids,
    comentarios,
    colaboradores: colaboradores ? [...porDemanda] : null,
    recorrencias: recorrencias
      ? { regras: recorrencias[0], de: recorrencias[1].map((x) => [x.id, x.r] as [string, string]) }
      : null,
  };
}
