import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  acessoADocumentos, confirmarDocumentos, enxergaPasta, idsDeDocumentosVisiveis, negado, paraUI, podeEditarDentro,
  SELECT_DOCUMENTO,
} from '@/lib/documentos-servidor';
import { MAXIMO_POR_ENVIO } from '@/lib/documentos';
import { registrarAtividade } from '@/lib/registrar-atividade';

export const dynamic = 'force-dynamic';

/**
 * Três leituras:
 *   ?pastaId=<id>  os arquivos de uma pasta
 *   ?busca=<texto> arquivos de qualquer pasta cujo nome contém o texto
 *   ?recentes=1    os últimos que entraram
 *
 * No modo compartilhado, tudo se limita ao que foi compartilhado com a pessoa.
 */
export async function GET(req: Request) {
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const escopo = check.escopo;
  // Quem só recebeu compartilhamentos não vê com quantos outros o item foi dividido.
  const paraTela = (d: Parameters<typeof paraUI>[0]) =>
    escopo ? { ...paraUI(d), compartilhadoCom: 0 } : paraUI(d);

  const params = new URL(req.url).searchParams;
  const pastaId = params.get('pastaId');
  const busca = params.get('busca')?.trim();

  if (pastaId) {
    // Pasta de passagem: só as subpastas liberadas aparecem, nenhum arquivo solto.
    if (escopo && escopo.passagem.has(pastaId)) return NextResponse.json([]);
    if (!(await enxergaPasta(escopo, pastaId))) {
      return NextResponse.json({ erro: 'Esta pasta não foi liberada para você.' }, { status: 403 });
    }
    const docs = await prisma.documento.findMany({
      where: { pastaId },
      select: SELECT_DOCUMENTO,
      orderBy: { nome: 'asc' },
    });
    return NextResponse.json(docs.map(paraTela));
  }

  if (busca) {
    // No modo compartilhado, o banco filtra pelo que foi liberado e devolve só os ids.
    const ids = escopo ? await idsDeDocumentosVisiveis(escopo, { busca, ordem: 'modificadoEm', limite: 200 }) : null;
    const docs = await prisma.documento.findMany({
      where: ids ? { id: { in: ids } } : { nome: { contains: busca, mode: 'insensitive' } },
      select: SELECT_DOCUMENTO,
      orderBy: { modificadoEm: 'desc' },
      take: 200,
    });
    return NextResponse.json(docs.map(paraTela));
  }

  if (params.get('recentes')) {
    const ids = escopo ? await idsDeDocumentosVisiveis(escopo, { ordem: 'criadoEm', limite: 50 }) : null;
    const docs = await prisma.documento.findMany({
      where: ids ? { id: { in: ids } } : {},
      select: SELECT_DOCUMENTO,
      orderBy: { criadoEm: 'desc' },
      take: 50,
    });
    return NextResponse.json(docs.map(paraTela));
  }

  return NextResponse.json({ erro: 'Informe a pasta, a busca ou ?recentes=1.' }, { status: 400 });
}

/** Registra na pasta os arquivos que o navegador já subiu ao R2. */
export async function POST(req: Request) {
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const corpo = await req.json().catch(() => null);
  const pastaId = typeof corpo?.pastaId === 'string' ? corpo.pastaId : '';
  if (!(await podeEditarDentro(check, pastaId || null))) {
    const n = negado();
    return NextResponse.json({ erro: n.erro }, { status: n.codigo });
  }
  const lista: unknown[] = Array.isArray(corpo?.arquivos) ? corpo.arquivos : [];
  if (lista.length === 0 || lista.length > MAXIMO_POR_ENVIO) {
    return NextResponse.json({ erro: 'Nenhum arquivo para registrar.' }, { status: 400 });
  }
  if (!pastaId || !(await prisma.pasta.findUnique({ where: { id: pastaId }, select: { id: true } }))) {
    return NextResponse.json({ erro: 'A pasta de destino não existe mais.' }, { status: 404 });
  }

  const confirmados = await confirmarDocumentos(lista, check.sessao.sub);
  if (!confirmados.ok) return NextResponse.json({ erro: confirmados.erro }, { status: 400 });

  await prisma.documento.createMany({
    data: confirmados.valor.map((d) => ({
      pastaId,
      nome: d.nome,
      tipo: d.tipo,
      tamanho: d.tamanho,
      chave: d.chave,
      origem: 'upload',
      autorId: check.sessao.sub,
      autorNome: check.sessao.nome,
    })),
  });
  await registrarAtividade(check.sessao.sub);
  return NextResponse.json({ ok: true, quantos: confirmados.valor.length }, { status: 201 });
}
