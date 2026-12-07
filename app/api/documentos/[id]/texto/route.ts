import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  acessoADocumentos, apagarSeSemUso, enxergaDocumento, negado, novaChaveDocumento,
  podeEditarDentro,
} from '@/lib/documentos-servidor';
import { gravarNoBucket, lerDoBucket } from '@/lib/r2';
import {
  codificar, decodificar, ehTextoEditavel, TAMANHO_MAXIMO_TEXTO, type Codificacao,
} from '@/lib/texto';
import { registrarAtividade } from '@/lib/registrar-atividade';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * Abre um arquivo de texto para o editor do Radar: o conteúdo já decodificado,
 * a codificação e as quebras de linha originais (para salvar igual) e a
 * versão — a data da última modificação, usada para não sobrescrever o que
 * outra pessoa salvou nesse meio-tempo.
 */
export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const doc = await prisma.documento.findUnique({
    where: { id },
    select: { id: true, pastaId: true, nome: true, chave: true, tamanho: true, modificadoEm: true },
  });
  if (!doc) return NextResponse.json({ erro: 'Arquivo não encontrado.' }, { status: 404 });
  if (!enxergaDocumento(check.escopo, doc)) {
    return NextResponse.json({ erro: 'Este arquivo não foi liberado para você.' }, { status: 403 });
  }
  if (!ehTextoEditavel(doc.nome)) {
    return NextResponse.json({ erro: 'Este tipo de arquivo não abre no editor de texto.' }, { status: 400 });
  }
  if (doc.tamanho > TAMANHO_MAXIMO_TEXTO) {
    return NextResponse.json({ erro: 'Arquivo grande demais para o editor (máximo de 2 MB). Baixe para editar.' }, { status: 400 });
  }

  const bytes = await lerDoBucket(doc.chave);
  if (!bytes) return NextResponse.json({ erro: 'O conteúdo deste arquivo não foi encontrado.' }, { status: 404 });
  const { texto, codificacao, crlf } = decodificar(bytes);

  return NextResponse.json({
    texto,
    codificacao,
    crlf,
    versao: doc.modificadoEm.toISOString(),
    podeEditar: podeEditarDentro(check, doc.pastaId),
  });
}

/**
 * Salva o texto: { texto, codificacao, crlf, versao }. Grava um objeto novo no
 * R2 e aponta o documento para ele — nunca sobrescreve o antigo, porque cópias
 * feitas com "duplicar" podem dividir o mesmo objeto. O antigo sai do bucket
 * se ninguém mais o usa.
 */
export async function PUT(req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const doc = await prisma.documento.findUnique({
    where: { id },
    select: { pastaId: true, nome: true, tipo: true, chave: true, modificadoEm: true },
  });
  if (!doc) return NextResponse.json({ erro: 'Arquivo não encontrado.' }, { status: 404 });
  if (!podeEditarDentro(check, doc.pastaId)) {
    const n = negado();
    return NextResponse.json({ erro: n.erro }, { status: n.codigo });
  }
  if (!ehTextoEditavel(doc.nome)) {
    return NextResponse.json({ erro: 'Este tipo de arquivo não abre no editor de texto.' }, { status: 400 });
  }

  const corpo = await req.json().catch(() => null);
  if (typeof corpo?.texto !== 'string') return NextResponse.json({ erro: 'Texto inválido.' }, { status: 400 });
  const codificacao: Codificacao = ['utf-8', 'utf-8-bom', 'windows-1252'].includes(corpo.codificacao)
    ? corpo.codificacao : 'utf-8';

  // Alguém salvou depois que este editor abriu: não passa por cima.
  if (typeof corpo.versao === 'string' && corpo.versao !== doc.modificadoEm.toISOString()) {
    return NextResponse.json(
      { erro: 'Outra pessoa salvou este arquivo enquanto você editava. Copie o seu texto, feche e abra de novo.', conflito: true },
      { status: 409 },
    );
  }

  const { bytes, perdidos } = codificar(corpo.texto, codificacao, corpo.crlf === true);
  if (bytes.length > TAMANHO_MAXIMO_TEXTO) {
    return NextResponse.json({ erro: 'O texto passou de 2 MB.' }, { status: 400 });
  }

  const chave = novaChaveDocumento(check.sessao.sub);
  await gravarNoBucket(chave, bytes, doc.tipo || 'text/plain');
  const atualizado = await prisma.documento.update({
    where: { id },
    data: { chave, tamanho: bytes.length, modificadoEm: new Date() },
    select: { modificadoEm: true, tamanho: true },
  });
  await apagarSeSemUso([doc.chave]);
  await registrarAtividade(check.sessao.sub);

  return NextResponse.json({
    versao: atualizado.modificadoEm.toISOString(),
    tamanho: atualizado.tamanho,
    perdidos,
  });
}
