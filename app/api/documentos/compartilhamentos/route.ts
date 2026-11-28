import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import type { PessoaCompartilhavel } from '@/lib/documentos';
import { acessoDeGestor } from '@/lib/documentos-servidor';

export const dynamic = 'force-dynamic';

type Alvo = { pastaId: string } | { documentoId: string };

/** ?pastaId=… ou ?documentoId=… (ou os mesmos campos no corpo), e confere que existe. */
async function lerAlvo(fonte: { pastaId?: unknown; documentoId?: unknown }): Promise<Alvo | null> {
  if (typeof fonte.pastaId === 'string' && fonte.pastaId) {
    const ok = await prisma.pasta.findUnique({ where: { id: fonte.pastaId }, select: { id: true } });
    return ok ? { pastaId: fonte.pastaId } : null;
  }
  if (typeof fonte.documentoId === 'string' && fonte.documentoId) {
    const ok = await prisma.documento.findUnique({ where: { id: fonte.documentoId }, select: { id: true } });
    return ok ? { documentoId: fonte.documentoId } : null;
  }
  return null;
}

/** Quem já recebeu o item e a lista de pessoas que podem receber. */
export async function GET(req: Request) {
  const check = await acessoDeGestor();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const p = new URL(req.url).searchParams;
  const alvo = await lerAlvo({ pastaId: p.get('pastaId'), documentoId: p.get('documentoId') });
  if (!alvo) return NextResponse.json({ erro: 'Item não encontrado.' }, { status: 404 });

  const [atuais, usuarios] = await Promise.all([
    prisma.compartilhamento.findMany({ where: alvo, select: { usuarioId: true } }),
    prisma.usuario.findMany({
      where: { ativo: true, id: { not: check.sessao.sub } },
      orderBy: { nome: 'asc' },
      select: { id: true, nome: true, avatar: true, recursosExperimentais: true, gestorDocumentos: true },
    }),
  ]);

  const pessoas: PessoaCompartilhavel[] = usuarios.map((u) => ({
    id: u.id, nome: u.nome, avatar: u.avatar,
    acessoCompleto: u.gestorDocumentos || u.recursosExperimentais,
  }));
  return NextResponse.json({ atuais: atuais.map((a) => a.usuarioId), pessoas });
}

/**
 * Define com quem o item fica compartilhado: { pastaId | documentoId,
 * usuarioIds }. Quem sai da lista perde o acesso; quem entra ganha. Para
 * contas que já veem a área inteira, o compartilhamento não muda o acesso:
 * serve para o item aparecer na aba "Compartilhados comigo" delas.
 */
export async function PUT(req: Request) {
  const check = await acessoDeGestor();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const corpo = await req.json().catch(() => null);
  const alvo = corpo ? await lerAlvo(corpo) : null;
  if (!alvo) return NextResponse.json({ erro: 'Item não encontrado.' }, { status: 404 });
  const pedidos: unknown[] = Array.isArray(corpo.usuarioIds) ? corpo.usuarioIds : [];

  const validos = await prisma.usuario.findMany({
    where: {
      AND: [
        { id: { in: pedidos.filter((x): x is string => typeof x === 'string') } },
        { id: { not: check.sessao.sub } },
      ],
      ativo: true,
    },
    select: { id: true },
  });
  const ids = validos.map((u) => u.id);

  await prisma.$transaction([
    prisma.compartilhamento.deleteMany({ where: { ...alvo, usuarioId: { notIn: ids } } }),
    prisma.compartilhamento.createMany({
      data: ids.map((usuarioId) => ({ ...alvo, usuarioId, criadoPorNome: check.sessao.nome })),
      skipDuplicates: true,
    }),
  ]);
  return NextResponse.json({ ok: true, compartilhadoCom: ids.length });
}
