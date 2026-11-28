import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ehTipoPerigoso, limparNome } from '@/lib/anexos';
import {
  acessoADocumentos, acessoCompleto, apagarSeSemUso, enxergaDocumento, escopoDe,
} from '@/lib/documentos-servidor';
import { linkDeLeitura } from '@/lib/r2';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * Confere o acesso e redireciona para um link curto do R2. ?baixar=1 força o
 * download; sem ele, PDF e imagem abrem no navegador. Tipos ativos (html, svg,
 * xml, js) sempre descem como download.
 */
export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const doc = await prisma.documento.findUnique({
    where: { id },
    select: { id: true, pastaId: true, nome: true, tipo: true, chave: true },
  });
  if (!doc) return NextResponse.json({ erro: 'Arquivo não encontrado.' }, { status: 404 });

  const escopo = check.modo === 'compartilhado' ? await escopoDe(check.sessao.sub) : null;
  if (!enxergaDocumento(escopo, doc)) {
    return NextResponse.json({ erro: 'Este arquivo não foi compartilhado com você.' }, { status: 403 });
  }

  const perigoso = ehTipoPerigoso(doc.tipo);
  const baixar = new URL(req.url).searchParams.get('baixar') === '1';
  const disposicao = baixar || perigoso ? 'attachment' : 'inline';

  const url = await linkDeLeitura(doc.chave, {
    tipo: perigoso ? 'application/octet-stream' : doc.tipo,
    disposicao: `${disposicao}; filename*=UTF-8''${encodeURIComponent(doc.nome)}`,
  });
  const resposta = NextResponse.redirect(url, 302);
  resposta.headers.set('cache-control', 'private, no-store');
  return resposta;
}

/** Renomear. */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoCompleto();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const corpo = await req.json().catch(() => null);
  const bruto = typeof corpo?.nome === 'string' ? corpo.nome.trim() : '';
  if (!bruto) return NextResponse.json({ erro: 'Dê um nome ao arquivo.' }, { status: 400 });
  const nome = limparNome(bruto);

  const doc = await prisma.documento.findUnique({ where: { id }, select: { id: true } });
  if (!doc) return NextResponse.json({ erro: 'Arquivo não encontrado.' }, { status: 404 });

  await prisma.documento.update({ where: { id }, data: { nome } });
  return NextResponse.json({ ok: true, nome });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoCompleto();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const doc = await prisma.documento.findUnique({ where: { id }, select: { chave: true } });
  if (!doc) return NextResponse.json({ erro: 'Arquivo não encontrado.' }, { status: 404 });

  await prisma.documento.delete({ where: { id } });
  await apagarSeSemUso([doc.chave]);
  return NextResponse.json({ ok: true });
}
