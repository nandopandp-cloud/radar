import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { CORES_PASTA, validarEmoji, validarNomePasta } from '@/lib/documentos';
import {
  acessoCompleto, apagarSeSemUso, idsDaSubarvore, nomeOcupado,
} from '@/lib/documentos-servidor';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * Renomear e personalizar. Cada campo é opcional: { nome }, { cor } e
 * { emoji } mudam só o que vier; cor ou emoji nulos voltam ao padrão.
 */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoCompleto();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const pasta = await prisma.pasta.findUnique({ where: { id }, select: { paiId: true } });
  if (!pasta) return NextResponse.json({ erro: 'Pasta não encontrada.' }, { status: 404 });

  const corpo = await req.json().catch(() => null);
  if (!corpo || typeof corpo !== 'object') {
    return NextResponse.json({ erro: 'JSON inválido.' }, { status: 400 });
  }
  const dados: { nome?: string; cor?: string | null; emoji?: string | null } = {};

  if ('nome' in corpo) {
    const nome = typeof corpo.nome === 'string' ? corpo.nome.trim() : '';
    const invalido = validarNomePasta(nome);
    if (invalido) return NextResponse.json({ erro: invalido }, { status: 400 });
    if (await nomeOcupado(pasta.paiId, nome, id)) {
      return NextResponse.json({ erro: `Já existe uma pasta "${nome}" aqui.` }, { status: 409 });
    }
    dados.nome = nome;
  }
  if ('cor' in corpo) {
    if (corpo.cor !== null && !CORES_PASTA.some((c) => c.id === corpo.cor)) {
      return NextResponse.json({ erro: 'Cor inválida.' }, { status: 400 });
    }
    // Azul é a cor padrão: gravar nulo deixa a pasta "sem personalização".
    dados.cor = corpo.cor === 'azul' ? null : corpo.cor;
  }
  if ('emoji' in corpo) {
    if (corpo.emoji !== null) {
      const invalido = typeof corpo.emoji === 'string' ? validarEmoji(corpo.emoji) : 'Emoji inválido.';
      if (invalido) return NextResponse.json({ erro: invalido }, { status: 400 });
    }
    dados.emoji = corpo.emoji === null ? null : String(corpo.emoji).trim();
  }

  await prisma.pasta.update({ where: { id }, data: dados });
  return NextResponse.json({ ok: true });
}

/**
 * Exclui a pasta com tudo o que há dentro. O banco apaga as subpastas, os
 * documentos e os compartilhamentos em cascata; os arquivos saem do R2 logo
 * em seguida, se nenhuma cópia (de "duplicar") ainda os usar.
 */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoCompleto();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const existe = await prisma.pasta.findUnique({ where: { id }, select: { id: true } });
  if (!existe) return NextResponse.json({ erro: 'Pasta não encontrada.' }, { status: 404 });

  const ids = await idsDaSubarvore(id);
  const documentos = await prisma.documento.findMany({
    where: { pastaId: { in: ids } },
    select: { chave: true },
  });

  await prisma.pasta.delete({ where: { id } });
  await apagarSeSemUso(documentos.map((d) => d.chave));
  return NextResponse.json({ ok: true, pastas: ids.length, arquivos: documentos.length });
}
