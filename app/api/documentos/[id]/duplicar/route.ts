import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { nomeDeCopia } from '@/lib/documentos';
import {
  acessoADocumentos, negado, paraUI, podeEditarDentro, SELECT_DOCUMENTO,
} from '@/lib/documentos-servidor';
import { registrarAtividade } from '@/lib/registrar-atividade';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * Duplica o arquivo na mesma pasta, como "Nome (cópia).ext". A cópia aponta
 * para o mesmo objeto do R2 — instantânea e sem ocupar espaço — e vira um
 * documento independente: renomear ou excluir um não mexe no outro.
 */
export async function POST(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const doc = await prisma.documento.findUnique({
    where: { id },
    select: { pastaId: true, nome: true, tipo: true, tamanho: true, chave: true, origem: true },
  });
  if (!doc) return NextResponse.json({ erro: 'Arquivo não encontrado.' }, { status: 404 });
  if (!(await podeEditarDentro(check, doc.pastaId))) {
    const n = negado();
    return NextResponse.json({ erro: n.erro }, { status: n.codigo });
  }

  const irmaos = new Set(
    (await prisma.documento.findMany({ where: { pastaId: doc.pastaId }, select: { nome: true } }))
      .map((d) => d.nome.toLowerCase()),
  );
  let n = 1;
  let nome = nomeDeCopia(doc.nome, true, n);
  while (irmaos.has(nome.toLowerCase())) nome = nomeDeCopia(doc.nome, true, ++n);

  const copia = await prisma.documento.create({
    data: {
      ...doc,
      nome,
      autorId: check.sessao.sub,
      autorNome: check.sessao.nome,
    },
    select: SELECT_DOCUMENTO,
  });
  await registrarAtividade(check.sessao.sub);
  return NextResponse.json(paraUI(copia), { status: 201 });
}
