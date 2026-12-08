import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { mesmoNome, validarNomePasta } from '@/lib/documentos';
import {
  acessoADocumentos, impressaoDaArvore, listarPastas, negado, nomeOcupado, paraUI, podeEditarDentro, SELECT_DOCUMENTO,
} from '@/lib/documentos-servidor';

export const dynamic = 'force-dynamic';

/**
 * A árvore inteira de uma vez, plana (cada pasta com seu paiId): a tela monta
 * a hierarquia. No modo completo vai junto o total armazenado; no modo
 * compartilhado, só o que foi compartilhado — pastas com o que há abaixo
 * delas e, em `avulsos`, arquivos compartilhados um a um.
 */
export async function GET(req: Request) {
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  // A árvore só sai do banco de novo se algo mudou: o navegador guarda a última
  // e pergunta com If-None-Match; sem mudança, a resposta é um 304 vazio.
  const versao = createHash('sha1')
    .update(`${check.modo}|${check.sessao.sub}|${await impressaoDaArvore()}`)
    .digest('base64url');
  const etag = `W/"${versao}"`;
  const cabecalhos = { etag, 'cache-control': 'private, no-cache' };
  if (req.headers.get('if-none-match') === etag) return new NextResponse(null, { status: 304, headers: cabecalhos });

  if (check.escopo) {
    const escopo = check.escopo;
    const [pastas, avulsos] = await Promise.all([
      listarPastas(escopo),
      prisma.documento.findMany({
        where: { id: { in: [...escopo.documentos] }, pastaId: { notIn: [...escopo.pastas] } },
        select: SELECT_DOCUMENTO,
        orderBy: { nome: 'asc' },
      }),
    ]);
    return NextResponse.json({
      modo: check.modo,
      pastas,
      avulsos: avulsos.map((d) => ({ ...paraUI(d), compartilhadoCom: 0 })),
      armazenamento: null,
      compartilhadosComigo: escopo.topo.size + escopo.documentos.size,
      podeEditarAlgo: escopo.editaveis.size > 0,
    }, { headers: cabecalhos });
  }

  const [pastas, total, compartilhadosComigo] = await Promise.all([
    listarPastas(),
    prisma.documento.aggregate({ _sum: { tamanho: true }, _count: { _all: true } }),
    prisma.compartilhamento.count({ where: { usuarioId: check.sessao.sub } }),
  ]);
  return NextResponse.json({
    modo: check.modo,
    pastas,
    avulsos: [],
    armazenamento: { bytes: total._sum.tamanho ?? 0, arquivos: total._count._all },
    // Quantos itens a aba "Compartilhados comigo" tem; zero esconde a aba.
    compartilhadosComigo,
    podeEditarAlgo: true,
  }, { headers: cabecalhos });
}

export async function POST(req: Request) {
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const corpo = await req.json().catch(() => null);
  const nome = typeof corpo?.nome === 'string' ? corpo.nome.trim() : '';
  const paiId = typeof corpo?.paiId === 'string' && corpo.paiId ? corpo.paiId : null;
  if (!podeEditarDentro(check, paiId)) {
    const n = negado();
    return NextResponse.json({ erro: n.erro }, { status: n.codigo });
  }

  const invalido = validarNomePasta(nome);
  if (invalido) return NextResponse.json({ erro: invalido }, { status: 400 });

  if (paiId && !(await prisma.pasta.findUnique({ where: { id: paiId }, select: { id: true } }))) {
    return NextResponse.json({ erro: 'A pasta onde você quer criar não existe mais.' }, { status: 404 });
  }
  if (await nomeOcupado(paiId, nome)) {
    // Envio de pasta inteira: a subpasta que já existe com esse nome é aproveitada.
    if (corpo?.reutilizar === true) {
      const irmas = await prisma.pasta.findMany({ where: { paiId }, select: { id: true, nome: true } });
      const existente = irmas.find((p) => mesmoNome(p.nome, nome));
      if (existente) return NextResponse.json({ id: existente.id, reaproveitada: true });
    }
    return NextResponse.json({ erro: `Já existe uma pasta "${nome}" aqui.` }, { status: 409 });
  }

  const pasta = await prisma.pasta.create({
    data: { nome, paiId, criadoPorNome: check.sessao.nome },
    select: { id: true },
  });
  return NextResponse.json(pasta, { status: 201 });
}
