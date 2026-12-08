import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { disposicaoComNome, ehTipoPerigoso, limparNome } from '@/lib/anexos';
import {
  acessoADocumentos, apagarSeSemUso, enxergaDocumento, negado, podeEditarDentro,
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

  const escopo = check.escopo;
  if (!(await enxergaDocumento(escopo, doc))) {
    return NextResponse.json({ erro: 'Este arquivo não foi compartilhado com você.' }, { status: 403 });
  }

  const perigoso = ehTipoPerigoso(doc.tipo);
  const baixar = new URL(req.url).searchParams.get('baixar') === '1';
  const disposicao = baixar || perigoso ? 'attachment' : 'inline';

  const url = await linkDeLeitura(doc.chave, {
    tipo: perigoso ? 'application/octet-stream' : doc.tipo,
    disposicao: disposicaoComNome(disposicao, doc.nome),
  });
  const resposta = NextResponse.redirect(url, 302);
  resposta.headers.set('cache-control', 'private, no-store');
  return resposta;
}

/** Renomear ({ nome }) e mover para outra pasta ({ pastaId }). */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const corpo = await req.json().catch(() => null);
  if (!corpo || typeof corpo !== 'object') {
    return NextResponse.json({ erro: 'JSON inválido.' }, { status: 400 });
  }

  const doc = await prisma.documento.findUnique({ where: { id }, select: { nome: true, pastaId: true } });
  if (!doc) return NextResponse.json({ erro: 'Arquivo não encontrado.' }, { status: 404 });
  if (!(await podeEditarDentro(check, doc.pastaId))) {
    const n = negado();
    return NextResponse.json({ erro: n.erro }, { status: n.codigo });
  }

  const dados: { nome?: string; pastaId?: string } = {};
  if ('nome' in corpo) {
    const bruto = typeof corpo.nome === 'string' ? corpo.nome.trim() : '';
    if (!bruto) return NextResponse.json({ erro: 'Dê um nome ao arquivo.' }, { status: 400 });
    dados.nome = limparNome(bruto);
  }
  if ('pastaId' in corpo) {
    // Arquivo sempre mora numa pasta: o primeiro nível só aceita pastas.
    const destino = typeof corpo.pastaId === 'string' ? corpo.pastaId : '';
    if (!destino || !(await prisma.pasta.findUnique({ where: { id: destino }, select: { id: true } }))) {
      return NextResponse.json({ erro: 'Escolha uma pasta de destino que exista.' }, { status: 400 });
    }
    if (!(await podeEditarDentro(check, destino))) {
      return NextResponse.json({ erro: 'Você não pode mover para essa pasta.' }, { status: 403 });
    }
    dados.pastaId = destino;
  }

  await prisma.documento.update({ where: { id }, data: dados });
  return NextResponse.json({ ok: true, nome: dados.nome ?? doc.nome, pastaId: dados.pastaId });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const doc = await prisma.documento.findUnique({ where: { id }, select: { chave: true, pastaId: true } });
  if (!doc) return NextResponse.json({ erro: 'Arquivo não encontrado.' }, { status: 404 });
  if (!(await podeEditarDentro(check, doc.pastaId))) {
    const n = negado();
    return NextResponse.json({ erro: n.erro }, { status: n.codigo });
  }

  await prisma.documento.delete({ where: { id } });
  await apagarSeSemUso([doc.chave]);
  return NextResponse.json({ ok: true });
}
