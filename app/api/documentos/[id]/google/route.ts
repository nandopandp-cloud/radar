import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { formatoGoogle } from '@/lib/edicao-google';
import { acessoADocumentos, negado, podeEditarDentro } from '@/lib/documentos-servidor';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * Registra que a pessoa começou a editar o documento no Google:
 * { googleId, googleModificadoEm } — a cópia que o navegador acabou de criar
 * no Drive dela. Se ela já tinha uma edição aberta deste documento, troca
 * pela nova.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const doc = await prisma.documento.findUnique({
    where: { id },
    select: { nome: true, pastaId: true, modificadoEm: true },
  });
  if (!doc) return NextResponse.json({ erro: 'Arquivo não encontrado.' }, { status: 404 });
  if (!(await podeEditarDentro(check, doc.pastaId))) {
    const n = negado();
    return NextResponse.json({ erro: n.erro }, { status: n.codigo });
  }
  if (!formatoGoogle(doc.nome)) {
    return NextResponse.json({ erro: 'Este tipo de arquivo não abre no Google.' }, { status: 400 });
  }

  const corpo = await req.json().catch(() => null);
  const googleId = typeof corpo?.googleId === 'string' ? corpo.googleId : '';
  if (!/^[\w-]{10,}$/.test(googleId)) return NextResponse.json({ erro: 'Cópia do Google inválida.' }, { status: 400 });
  const googleModificadoEm = typeof corpo?.googleModificadoEm === 'string' ? new Date(corpo.googleModificadoEm) : null;

  const usuarioId = check.sessao.sub;
  await prisma.edicaoGoogle.upsert({
    where: { documentoId_usuarioId: { documentoId: id, usuarioId } },
    create: { documentoId: id, usuarioId, googleId, versao: doc.modificadoEm, googleModificadoEm },
    update: { googleId, versao: doc.modificadoEm, googleModificadoEm, iniciadoEm: new Date(), sincronizadoEm: null },
  });
  return NextResponse.json({ ok: true }, { status: 201 });
}

/** Encerra a edição (o navegador já apagou a cópia no Google). */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });
  await prisma.edicaoGoogle.deleteMany({ where: { documentoId: id, usuarioId: check.sessao.sub } });
  return NextResponse.json({ ok: true });
}
