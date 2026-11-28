import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { validarNomePasta } from '@/lib/documentos';
import { acessoADocumentos, listarPastas, nomeOcupado } from '@/lib/documentos-servidor';

export const dynamic = 'force-dynamic';

/**
 * A árvore inteira de uma vez, plana (cada pasta com seu paiId): a tela monta
 * a hierarquia. Junto vai o total armazenado, para a barra de uso.
 */
export async function GET() {
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const [pastas, total] = await Promise.all([
    listarPastas(),
    prisma.documento.aggregate({ _sum: { tamanho: true }, _count: { _all: true } }),
  ]);
  return NextResponse.json({
    pastas,
    armazenamento: { bytes: total._sum.tamanho ?? 0, arquivos: total._count._all },
  });
}

export async function POST(req: Request) {
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const corpo = await req.json().catch(() => null);
  const nome = typeof corpo?.nome === 'string' ? corpo.nome.trim() : '';
  const paiId = typeof corpo?.paiId === 'string' && corpo.paiId ? corpo.paiId : null;

  const invalido = validarNomePasta(nome);
  if (invalido) return NextResponse.json({ erro: invalido }, { status: 400 });

  if (paiId && !(await prisma.pasta.findUnique({ where: { id: paiId }, select: { id: true } }))) {
    return NextResponse.json({ erro: 'A pasta onde você quer criar não existe mais.' }, { status: 404 });
  }
  if (await nomeOcupado(paiId, nome)) {
    return NextResponse.json({ erro: `Já existe uma pasta "${nome}" aqui.` }, { status: 409 });
  }

  const pasta = await prisma.pasta.create({
    data: { nome, paiId, criadoPorNome: check.sessao.nome },
    select: { id: true },
  });
  return NextResponse.json(pasta, { status: 201 });
}
