import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { formatoGoogle } from '@/lib/edicao-google';
import {
  acessoADocumentos, apagarSeSemUso, confirmarDocumentos, negado, podeEditarDentro,
} from '@/lib/documentos-servidor';
import { registrarAtividade } from '@/lib/registrar-atividade';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * Traz para o Radar a versão editada no Google: { chave, googleModificadoEm }.
 * O navegador exportou do Google e já subiu os bytes ao R2 em `chave`.
 *
 * O documento sempre passa a apontar para o conteúdo novo, mesmo que outra
 * pessoa tenha alterado o arquivo nesse meio-tempo: a última versão salva
 * vale, sem gerar cópia (decisão do cliente).
 */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const usuarioId = check.sessao.sub;
  const edicao = await prisma.edicaoGoogle.findUnique({
    where: { documentoId_usuarioId: { documentoId: id, usuarioId } },
    select: { id: true, versao: true },
  });
  if (!edicao) return NextResponse.json({ erro: 'Esta edição no Google já foi encerrada.' }, { status: 404 });

  const doc = await prisma.documento.findUnique({
    where: { id },
    select: { nome: true, tipo: true, pastaId: true, chave: true, modificadoEm: true, origem: true },
  });
  if (!doc) return NextResponse.json({ erro: 'Arquivo não encontrado.' }, { status: 404 });
  if (!(await podeEditarDentro(check, doc.pastaId))) {
    const n = negado();
    return NextResponse.json({ erro: n.erro }, { status: n.codigo });
  }
  const formato = formatoGoogle(doc.nome);
  if (!formato) return NextResponse.json({ erro: 'Formato não suportado.' }, { status: 400 });

  const corpo = await req.json().catch(() => null);
  const confirmados = await confirmarDocumentos(
    [{ nome: doc.nome, tipo: formato.exportar, chave: corpo?.chave }],
    usuarioId,
  );
  if (!confirmados.ok) return NextResponse.json({ erro: confirmados.erro }, { status: 400 });
  const novo = confirmados.valor[0];
  const googleModificadoEm = typeof corpo?.googleModificadoEm === 'string' ? new Date(corpo.googleModificadoEm) : null;
  const agora = new Date();

  await prisma.$transaction([
    prisma.documento.update({
      where: { id },
      data: { chave: novo.chave, tamanho: novo.tamanho, tipo: formato.exportar, modificadoEm: agora },
    }),
    prisma.edicaoGoogle.update({
      where: { id: edicao.id },
      data: { versao: agora, googleModificadoEm, sincronizadoEm: agora },
    }),
  ]);
  await apagarSeSemUso([doc.chave]);
  await registrarAtividade(usuarioId);
  return NextResponse.json({ conflito: false, tamanho: novo.tamanho, modificadoEm: agora.toISOString() });
}
