import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import type { EdicaoGoogleUI } from '@/lib/edicao-google';
import { acessoADocumentos } from '@/lib/documentos-servidor';

export const dynamic = 'force-dynamic';

/** As edições no Google em andamento da própria pessoa — o sincronizador consulta isto. */
export async function GET() {
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const edicoes = await prisma.edicaoGoogle.findMany({
    where: { usuarioId: check.sessao.sub },
    orderBy: { iniciadoEm: 'asc' },
    select: {
      id: true, documentoId: true, googleId: true, googleModificadoEm: true, sincronizadoEm: true,
      documento: { select: { nome: true, pastaId: true } },
    },
  });
  const lista: EdicaoGoogleUI[] = edicoes.map((e) => ({
    id: e.id,
    documentoId: e.documentoId,
    googleId: e.googleId,
    nome: e.documento.nome,
    pastaId: e.documento.pastaId,
    googleModificadoEm: e.googleModificadoEm?.toISOString() ?? null,
    sincronizadoEm: e.sincronizadoEm?.toISOString() ?? null,
  }));
  return NextResponse.json(lista);
}
