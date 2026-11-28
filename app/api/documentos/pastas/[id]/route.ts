import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { validarNomePasta } from '@/lib/documentos';
import {
  acessoADocumentos, apagarChaves, idsDaSubarvore, nomeOcupado,
} from '@/lib/documentos-servidor';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** Renomear. */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const pasta = await prisma.pasta.findUnique({ where: { id }, select: { paiId: true } });
  if (!pasta) return NextResponse.json({ erro: 'Pasta não encontrada.' }, { status: 404 });

  const corpo = await req.json().catch(() => null);
  const nome = typeof corpo?.nome === 'string' ? corpo.nome.trim() : '';
  const invalido = validarNomePasta(nome);
  if (invalido) return NextResponse.json({ erro: invalido }, { status: 400 });
  if (await nomeOcupado(pasta.paiId, nome, id)) {
    return NextResponse.json({ erro: `Já existe uma pasta "${nome}" aqui.` }, { status: 409 });
  }

  await prisma.pasta.update({ where: { id }, data: { nome } });
  return NextResponse.json({ ok: true });
}

/**
 * Exclui a pasta com tudo o que há dentro. O banco apaga as subpastas e os
 * documentos em cascata; os arquivos saem do R2 logo em seguida.
 */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const existe = await prisma.pasta.findUnique({ where: { id }, select: { id: true } });
  if (!existe) return NextResponse.json({ erro: 'Pasta não encontrada.' }, { status: 404 });

  const ids = await idsDaSubarvore(id);
  const documentos = await prisma.documento.findMany({
    where: { pastaId: { in: ids } },
    select: { chave: true },
  });

  await prisma.pasta.delete({ where: { id } });
  await apagarChaves(documentos.map((d) => d.chave));
  return NextResponse.json({ ok: true, pastas: ids.length, arquivos: documentos.length });
}
