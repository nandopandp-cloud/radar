import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import type { AcessoUI, PessoaPermissoes } from '@/lib/documentos';
import { acessoDeGestor, idsDaSubarvore } from '@/lib/documentos-servidor';

export const dynamic = 'force-dynamic';

/**
 * A visão dos gestores: todas as contas ativas, quem é gestor e, para cada
 * pessoa, as pastas e os arquivos liberados com o nível de cada um.
 *
 * Com ?pastaId=…, responde a pergunta inversa: quem acessa esta pasta — os
 * gestores e quem tem liberação nela ou numa pasta acima (herdada).
 */
export async function GET(req: Request) {
  const check = await acessoDeGestor();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const pastaId = new URL(req.url).searchParams.get('pastaId');
  if (pastaId) return quemAcessa(pastaId);

  const [usuarios, pastas] = await Promise.all([
    prisma.usuario.findMany({
      where: { ativo: true },
      orderBy: { nome: 'asc' },
      select: {
        id: true, nome: true, avatar: true, equipe: true,
        gestorDocumentos: true, recursosExperimentais: true,
        compartilhamentos: {
          orderBy: { criadoEm: 'asc' },
          select: {
            id: true, pastaId: true, nivel: true, criadoPorNome: true, criadoEm: true,
            documento: { select: { id: true, nome: true, pastaId: true } },
          },
        },
      },
    }),
    // Para montar o caminho de cada pasta liberada sem uma consulta por item.
    prisma.pasta.findMany({ select: { id: true, nome: true, paiId: true } }),
  ]);

  const porId = new Map(pastas.map((p) => [p.id, p]));
  const caminho = (id: string | null) => {
    const partes: string[] = [];
    let atual = id ? porId.get(id) : undefined;
    while (atual) {
      partes.unshift(atual.nome);
      atual = atual.paiId ? porId.get(atual.paiId) : undefined;
    }
    return partes.join(' › ');
  };

  /** A liberação de passagem acima desta pasta, entre as da própria pessoa. */
  const entradaAcima = (pastaId: string, entradas: Map<string, string>) => {
    let atual = porId.get(pastaId)?.paiId ?? null;
    while (atual) {
      if (entradas.has(atual)) return entradas.get(atual)!;
      atual = porId.get(atual)?.paiId ?? null;
    }
    return null;
  };

  const pessoas: PessoaPermissoes[] = usuarios.map((u) => {
    const entradas = new Map(u.compartilhamentos.flatMap((c) =>
      (c.pastaId && c.nivel === 'passagem' ? [[c.pastaId, c.id] as const] : [])));
    return {
    id: u.id,
    nome: u.nome,
    avatar: u.avatar,
    equipe: u.equipe,
    gestor: u.gestorDocumentos,
    contaDeTeste: u.recursosExperimentais,
    acessos: u.compartilhamentos.flatMap((c): AcessoUI[] => {
      const base = {
        id: c.id,
        nivel: (c.nivel === 'editar' || c.nivel === 'passagem' ? c.nivel : 'ver') as AcessoUI['nivel'],
        dentroDe: c.pastaId ? entradaAcima(c.pastaId, entradas) : null,
        criadoPorNome: c.criadoPorNome,
        criadoEm: c.criadoEm.toISOString(),
      };
      if (c.pastaId && porId.has(c.pastaId)) {
        return [{ ...base, tipo: 'pasta', alvoId: c.pastaId, nome: porId.get(c.pastaId)!.nome, caminho: caminho(c.pastaId) }];
      }
      if (c.documento) {
        return [{
          ...base, tipo: 'documento', alvoId: c.documento.id, nome: c.documento.nome,
          caminho: `${caminho(c.documento.pastaId)} › ${c.documento.nome}`,
        }];
      }
      return [];
    }),
    };
  });

  return NextResponse.json(pessoas);
}

/** Libera uma pasta inteira para uma pessoa: { usuarioId, pastaId, nivel }. Se já tinha, troca o nível. */
export async function POST(req: Request) {
  const check = await acessoDeGestor();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const corpo = await req.json().catch(() => null);
  const usuarioId = typeof corpo?.usuarioId === 'string' ? corpo.usuarioId : '';
  const pastaId = typeof corpo?.pastaId === 'string' ? corpo.pastaId : '';
  const nivel = corpo?.nivel === 'ver' ? 'ver' : 'editar';

  const [usuario, pasta] = await Promise.all([
    prisma.usuario.findFirst({ where: { id: usuarioId, ativo: true }, select: { id: true } }),
    prisma.pasta.findUnique({ where: { id: pastaId }, select: { id: true } }),
  ]);
  if (!usuario) return NextResponse.json({ erro: 'Pessoa não encontrada.' }, { status: 404 });
  if (!pasta) return NextResponse.json({ erro: 'Pasta não encontrada.' }, { status: 404 });

  // A pasta inteira cobre tudo o que está dentro: liberações de subpastas
  // (inclusive as escolhidas quando ela era de passagem) deixam de ser necessárias.
  const dentro = (await idsDaSubarvore(pastaId)).filter((p) => p !== pastaId);
  await prisma.$transaction([
    prisma.compartilhamento.deleteMany({ where: { usuarioId, pastaId: { in: dentro } } }),
    prisma.compartilhamento.upsert({
      where: { usuarioId_pastaId: { usuarioId, pastaId } },
      create: { usuarioId, pastaId, nivel, criadoPorNome: check.sessao.nome },
      update: { nivel },
    }),
  ]);
  return NextResponse.json({ ok: true }, { status: 201 });
}

/** Quem vê a pasta: gestores, e liberações nela ou em qualquer pasta acima. */
async function quemAcessa(pastaId: string) {
  // A cadeia de pastas da escolhida até o primeiro nível.
  const acima = await prisma.$queryRaw<{ id: string; nome: string; profundidade: number }[]>`
    WITH RECURSIVE cadeia(id, nome, "paiId", profundidade) AS (
      SELECT id, nome, "paiId", 0 FROM "Pasta" WHERE id = ${pastaId}
      UNION ALL
      SELECT p.id, p.nome, p."paiId", c.profundidade + 1 FROM "Pasta" p JOIN cadeia c ON p.id = c."paiId"
    )
    SELECT id, nome, profundidade FROM cadeia ORDER BY profundidade
  `;
  if (acima.length === 0) return NextResponse.json({ erro: 'Pasta não encontrada.' }, { status: 404 });
  const nomeDe = new Map(acima.map((a) => [a.id, a.nome]));

  const [gestores, liberacoes] = await Promise.all([
    prisma.usuario.findMany({
      where: { ativo: true, OR: [{ gestorDocumentos: true }, { recursosExperimentais: true }] },
      orderBy: { nome: 'asc' },
      select: { id: true, nome: true, avatar: true, gestorDocumentos: true },
    }),
    prisma.compartilhamento.findMany({
      // Passagem não dá acesso ao conteúdo: só mostra o caminho.
      where: { pastaId: { in: acima.map((a) => a.id) }, usuario: { ativo: true }, nivel: { not: 'passagem' } },
      select: {
        id: true, pastaId: true, nivel: true,
        usuario: { select: { id: true, nome: true, avatar: true } },
      },
    }),
  ]);

  return NextResponse.json({
    gestores: gestores.map((g) => ({
      id: g.id, nome: g.nome, avatar: g.avatar, contaDeTeste: !g.gestorDocumentos,
    })),
    acessos: liberacoes
      .map((l) => ({
        id: l.id,
        usuario: l.usuario,
        nivel: l.nivel === 'editar' ? 'editar' : 'ver',
        // Liberação feita numa pasta acima: vale aqui por herança.
        herdadoDe: l.pastaId === pastaId ? null : { id: l.pastaId!, nome: nomeDe.get(l.pastaId!) ?? '' },
      }))
      .sort((a, b) => a.usuario.nome.localeCompare(b.usuario.nome, 'pt-BR')),
  });
}
