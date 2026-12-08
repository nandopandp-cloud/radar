import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { mesmoNome, validarNomePasta } from '@/lib/documentos';
import {
  acessoADocumentos, avulsosDoEscopo, listarPastas, marcaDaArvore, marcaDoEscopo, type MarcaArvore, mudancasNaArvore,
  mudancasNoEscopo, negado, nomeOcupado, podeEditarDentro,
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
  const escopo = check.escopo;
  const cabecalhos = { 'cache-control': 'private, no-store' };

  /*
   * A árvore inteira chega a ~3 MB saindo do banco (também no modo
   * compartilhado: há quem veja 14 mil pastas). Quem já tem uma cópia manda a
   * marca dela (?desde=) e recebe só o que mudou — pastas alteradas, ids se
   * alguma sumiu, e contagens só se mudaram. A marca custa poucos bytes.
   */
  const [geral, daPessoa] = await Promise.all([marcaDaArvore(), escopo ? marcaDoEscopo(escopo) : null]);
  const marca: MarcaArvore = { ...geral, ...daPessoa, m: check.modo };
  const compartilhadosComigo = escopo
    ? escopo.topo.size + escopo.documentos.size
    : await prisma.compartilhamento.count({ where: { usuarioId: check.sessao.sub } });
  const desde = lerMarca(new URL(req.url).searchParams.get('desde'));

  if (desde && (desde.m ?? 'completo') === check.modo) {
    const mesma = escopo
      ? desde.t === marca.t && desde.e === marca.e && desde.s === marca.s && desde.ds === marca.ds
      : desde.t === marca.t && desde.n === marca.n && desde.p === marca.p && desde.d === marca.d && desde.c === marca.c;
    if (mesma) return NextResponse.json({ tipo: 'igual', marca, compartilhadosComigo }, { headers: cabecalhos });

    if (escopo) {
      const mudancas = await mudancasNoEscopo(escopo, desde, marca);
      if (mudancas) {
        return NextResponse.json({ tipo: 'mudancas', marca, modo: check.modo, ...mudancas, compartilhadosComigo }, { headers: cabecalhos });
      }
    } else {
      const [mudancas, total] = await Promise.all([
        mudancasNaArvore(desde, marca),
        desde.d !== marca.d ? prisma.documento.aggregate({ _sum: { tamanho: true }, _count: { _all: true } }) : null,
      ]);
      return NextResponse.json({
        tipo: 'mudancas',
        marca,
        modo: check.modo,
        ...mudancas,
        armazenamento: total ? { bytes: total._sum.tamanho ?? 0, arquivos: total._count._all } : undefined,
        compartilhadosComigo,
      }, { headers: cabecalhos });
    }
  }

  if (escopo) {
    // Modo compartilhado: só o que foi liberado — pastas com o que há abaixo
    // delas e, em `avulsos`, arquivos compartilhados um a um.
    const [pastas, avulsos] = await Promise.all([listarPastas(escopo), avulsosDoEscopo(escopo)]);
    return NextResponse.json({
      tipo: 'inteira',
      marca,
      modo: check.modo,
      pastas,
      avulsos,
      armazenamento: null,
      compartilhadosComigo,
      podeEditarAlgo: escopo.raizesEditaveis.size > 0,
    }, { headers: cabecalhos });
  }

  const [pastas, total] = await Promise.all([
    listarPastas(),
    prisma.documento.aggregate({ _sum: { tamanho: true }, _count: { _all: true } }),
  ]);
  return NextResponse.json({
    tipo: 'inteira',
    marca,
    modo: check.modo,
    pastas,
    avulsos: [],
    armazenamento: { bytes: total._sum.tamanho ?? 0, arquivos: total._count._all },
    // Quantos itens a aba "Compartilhados comigo" tem; zero esconde a aba.
    compartilhadosComigo,
    podeEditarAlgo: true,
  }, { headers: cabecalhos });
}

/** A marca que o navegador mandou (base64url de JSON); null se não veio ou não serve. */
function lerMarca(v: string | null): MarcaArvore | null {
  if (!v || v.length > 2000) return null;
  try {
    const m = JSON.parse(Buffer.from(v, 'base64url').toString('utf8'));
    if (typeof m?.t !== 'string' || typeof m?.n !== 'number' || typeof m?.p !== 'string'
      || typeof m?.d !== 'string' || typeof m?.c !== 'string') return null;
    if (m.t && Number.isNaN(Date.parse(m.t))) return null;
    if (['m', 'e', 's', 'ds'].some((k) => m[k] !== undefined && typeof m[k] !== 'string')) return null;
    return m as MarcaArvore;
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const corpo = await req.json().catch(() => null);
  const nome = typeof corpo?.nome === 'string' ? corpo.nome.trim() : '';
  const paiId = typeof corpo?.paiId === 'string' && corpo.paiId ? corpo.paiId : null;
  if (!(await podeEditarDentro(check, paiId))) {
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
