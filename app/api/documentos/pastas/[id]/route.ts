import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { CORES_PASTA, validarEmoji, validarNomePasta } from '@/lib/documentos';
import {
  acessoADocumentos, apagarSeSemUso, idsDaSubarvore, negado, nomeOcupado, podeAlterarPasta,
  podeEditarDentro,
} from '@/lib/documentos-servidor';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * Renomear, mover e personalizar. Cada campo é opcional: { nome }, { paiId },
 * { cor } e { emoji } mudam só o que vier. paiId nulo leva a pasta para o
 * primeiro nível; cor ou emoji nulos voltam ao padrão.
 */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });
  if (!(await podeAlterarPasta(check, id))) {
    const n = negado();
    return NextResponse.json({ erro: n.erro }, { status: n.codigo });
  }

  const pasta = await prisma.pasta.findUnique({ where: { id }, select: { nome: true, paiId: true } });
  if (!pasta) return NextResponse.json({ erro: 'Pasta não encontrada.' }, { status: 404 });

  const corpo = await req.json().catch(() => null);
  if (!corpo || typeof corpo !== 'object') {
    return NextResponse.json({ erro: 'JSON inválido.' }, { status: 400 });
  }
  const dados: { nome?: string; paiId?: string | null; cor?: string | null; emoji?: string | null } = {};

  if ('nome' in corpo) {
    const nome = typeof corpo.nome === 'string' ? corpo.nome.trim() : '';
    const invalido = validarNomePasta(nome);
    if (invalido) return NextResponse.json({ erro: invalido }, { status: 400 });
    dados.nome = nome;
  }
  if ('paiId' in corpo) {
    const destino = typeof corpo.paiId === 'string' && corpo.paiId ? corpo.paiId : null;
    if (!(await podeEditarDentro(check, destino))) {
      return NextResponse.json({ erro: 'Você não pode mover para essa pasta.' }, { status: 403 });
    }
    if (destino) {
      if (!(await prisma.pasta.findUnique({ where: { id: destino }, select: { id: true } }))) {
        return NextResponse.json({ erro: 'A pasta de destino não existe mais.' }, { status: 404 });
      }
      // A própria pasta ou qualquer coisa abaixo dela criaria um ciclo na árvore.
      if ((await idsDaSubarvore(id)).includes(destino)) {
        return NextResponse.json(
          { erro: 'Uma pasta não pode ir para dentro dela mesma nem de uma subpasta sua.' },
          { status: 400 },
        );
      }
    }
    dados.paiId = destino;
  }
  // Nome e lugar finais não podem repetir uma pasta irmã.
  const nomeFinal = dados.nome ?? pasta.nome;
  const paiFinal = 'paiId' in dados ? dados.paiId ?? null : pasta.paiId;
  if ((dados.nome !== undefined || 'paiId' in dados) && await nomeOcupado(paiFinal, nomeFinal, id)) {
    return NextResponse.json(
      { erro: `Já existe uma pasta "${nomeFinal}" ${'paiId' in dados ? 'no destino' : 'aqui'}.` },
      { status: 409 },
    );
  }
  if ('cor' in corpo) {
    if (corpo.cor !== null && !CORES_PASTA.some((c) => c.id === corpo.cor)) {
      return NextResponse.json({ erro: 'Cor inválida.' }, { status: 400 });
    }
    // Azul é a cor padrão: gravar nulo deixa a pasta "sem personalização".
    dados.cor = corpo.cor === 'azul' ? null : corpo.cor;
  }
  if ('emoji' in corpo) {
    if (corpo.emoji !== null) {
      const invalido = typeof corpo.emoji === 'string' ? validarEmoji(corpo.emoji) : 'Emoji inválido.';
      if (invalido) return NextResponse.json({ erro: invalido }, { status: 400 });
    }
    dados.emoji = corpo.emoji === null ? null : String(corpo.emoji).trim();
  }

  await prisma.pasta.update({ where: { id }, data: dados });
  return NextResponse.json({ ok: true });
}

/**
 * Exclui a pasta com tudo o que há dentro. O banco apaga as subpastas, os
 * documentos e os compartilhamentos em cascata; os arquivos saem do R2 logo
 * em seguida, se nenhuma cópia (de "duplicar") ainda os usar.
 */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });
  if (!(await podeAlterarPasta(check, id))) {
    const n = negado();
    return NextResponse.json({ erro: n.erro }, { status: n.codigo });
  }

  const existe = await prisma.pasta.findUnique({ where: { id }, select: { id: true } });
  if (!existe) return NextResponse.json({ erro: 'Pasta não encontrada.' }, { status: 404 });

  const ids = await idsDaSubarvore(id);
  const documentos = await prisma.documento.findMany({
    where: { pastaId: { in: ids } },
    select: { chave: true },
  });

  await prisma.pasta.delete({ where: { id } });
  await apagarSeSemUso(documentos.map((d) => d.chave));
  return NextResponse.json({ ok: true, pastas: ids.length, arquivos: documentos.length });
}
