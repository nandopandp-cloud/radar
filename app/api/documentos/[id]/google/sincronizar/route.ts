import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { formatoGoogle } from '@/lib/edicao-google';
import { nomeDeCopia } from '@/lib/documentos';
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
 * Se o documento não mudou no Radar desde a última sincronização, ele passa a
 * apontar para o conteúdo novo. Se mudou (outra pessoa editou ou enviou uma
 * versão), nada é sobrescrito: a versão do Google entra como cópia ao lado,
 * "Nome (editado no Google).ext", e a edição continua salvando nessa cópia.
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
  if (!podeEditarDentro(check, doc.pastaId)) {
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

  // Mudou por outro caminho desde a última sincronização: vira cópia ao lado.
  if (doc.modificadoEm.getTime() !== edicao.versao.getTime()) {
    const irmaos = new Set(
      (await prisma.documento.findMany({ where: { pastaId: doc.pastaId }, select: { nome: true } }))
        .map((d) => d.nome.toLowerCase()),
    );
    const base = doc.nome.replace(/(\.[^.]+)?$/, ' (editado no Google)$1');
    let nome = base;
    for (let n = 2; irmaos.has(nome.toLowerCase()); n++) nome = nomeDeCopia(base, true, n);
    const copia = await prisma.documento.create({
      data: {
        pastaId: doc.pastaId, nome, tipo: formato.exportar, tamanho: novo.tamanho, chave: novo.chave,
        origem: doc.origem, autorId: usuarioId, autorNome: check.sessao.nome, modificadoEm: agora,
      },
      select: { id: true },
    });
    await prisma.edicaoGoogle.update({
      where: { id: edicao.id },
      data: { documentoId: copia.id, versao: agora, googleModificadoEm, sincronizadoEm: agora },
    });
    await registrarAtividade(usuarioId);
    return NextResponse.json({ conflito: true, nome, documentoId: copia.id });
  }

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
