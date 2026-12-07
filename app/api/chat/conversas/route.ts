import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  avisarConversa, conversasDe, mensagemDoSistema, negado, sessaoDoChat,
} from '@/lib/chat-servidor';
import { chaveDireta, MAXIMO_MEMBROS_GRUPO, TAMANHO_MAXIMO_NOME_GRUPO } from '@/lib/chat';

export const dynamic = 'force-dynamic';

/** As conversas de quem pede, da mais recente para a mais antiga. */
export async function GET() {
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  return NextResponse.json(await conversasDe(check.sessao.sub));
}

/**
 * Abre uma conversa.
 * - { tipo: 'DIRETA', usuarioId }: devolve a conversa da dupla, criando se preciso.
 * - { tipo: 'GRUPO', nome, membros: [ids] }: cria o grupo; quem cria é administrador.
 */
export async function POST(req: Request) {
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const eu = check.sessao.sub;

  const corpo = await req.json().catch(() => null);
  if (!corpo) return NextResponse.json({ erro: 'JSON inválido.' }, { status: 400 });

  if (corpo.tipo === 'DIRETA') {
    const outro = typeof corpo.usuarioId === 'string' ? corpo.usuarioId : '';
    if (!outro || outro === eu) return NextResponse.json({ erro: 'Escolha outra pessoa.' }, { status: 400 });
    const existe = await prisma.usuario.findFirst({ where: { id: outro, ativo: true }, select: { id: true } });
    if (!existe) return NextResponse.json({ erro: 'Pessoa não encontrada.' }, { status: 404 });

    const chave = chaveDireta(eu, outro);
    let conversa = await prisma.conversa.findUnique({ where: { chaveDireta: chave }, select: { id: true } });
    if (!conversa) {
      try {
        conversa = await prisma.conversa.create({
          data: {
            tipo: 'DIRETA',
            chaveDireta: chave,
            criadaPorId: eu,
            participantes: { create: [{ usuarioId: eu }, { usuarioId: outro }] },
          },
          select: { id: true },
        });
      } catch (e) {
        // Os dois abriram a conversa ao mesmo tempo: fica a que chegou primeiro.
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
        conversa = await prisma.conversa.findUnique({ where: { chaveDireta: chave }, select: { id: true } });
      }
    }
    const [ui] = await conversasDe(eu, [conversa!.id], true);
    return NextResponse.json(ui, { status: 201 });
  }

  if (corpo.tipo === 'GRUPO') {
    const nome = String(corpo.nome ?? '').trim().replace(/\s+/g, ' ');
    if (!nome) return NextResponse.json({ erro: 'Dê um nome ao grupo.' }, { status: 400 });
    if (nome.length > TAMANHO_MAXIMO_NOME_GRUPO) {
      return NextResponse.json({ erro: `O nome pode ter no máximo ${TAMANHO_MAXIMO_NOME_GRUPO} caracteres.` }, { status: 400 });
    }
    const pedidos: string[] = Array.isArray(corpo.membros)
      ? [...new Set<string>(corpo.membros.filter((m: unknown): m is string => typeof m === 'string' && m !== eu))]
      : [];
    if (pedidos.length + 1 > MAXIMO_MEMBROS_GRUPO) {
      return NextResponse.json({ erro: `Um grupo pode ter no máximo ${MAXIMO_MEMBROS_GRUPO} pessoas.` }, { status: 400 });
    }
    const membros = (await prisma.usuario.findMany({
      where: { id: { in: pedidos }, ativo: true },
      select: { id: true },
    })).map((u) => u.id);
    if (membros.length === 0) return NextResponse.json({ erro: 'Escolha pelo menos uma pessoa.' }, { status: 400 });

    const conversa = await prisma.conversa.create({
      data: {
        tipo: 'GRUPO',
        nome,
        criadaPorId: eu,
        participantes: {
          create: [{ usuarioId: eu, administrador: true }, ...membros.map((usuarioId) => ({ usuarioId }))],
        },
      },
      select: { id: true },
    });
    await mensagemDoSistema(conversa.id, `${check.sessao.nome} criou o grupo "${nome}".`);
    await avisarConversa([eu, ...membros], conversa.id);
    const [ui] = await conversasDe(eu, [conversa.id]);
    return NextResponse.json(ui, { status: 201 });
  }

  return NextResponse.json({ erro: 'Tipo de conversa inválido.' }, { status: 400 });
}
