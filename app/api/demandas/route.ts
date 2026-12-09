import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { sessaoAtual } from '@/lib/auth';
import { diaParaDate, paraDiaISO } from '@/lib/datas';
import { ehOrigem, ehPrioridade, ehStatus } from '@/lib/dominio';
import { registrarAtividade } from '@/lib/registrar-atividade';
import { registrarNovidades } from '@/lib/novidades-demanda';
import {
  escopoDaLista, INCLUDE_LISTA, lerMarcaLista, marcaDaLista, mesmaMarca, mudancasNaLista, ORDEM_LISTA,
} from '@/lib/demandas-lista';

export const dynamic = 'force-dynamic';

/**
 * Lista demandas. Analista vê as próprias, as em que é colaborador e aquelas
 * em que foi mencionado num comentário; admin vê as de todos e pode filtrar
 * por pessoa com ?autorId= (responsável ou colaboradora).
 * O recorte por mês (?de=&ate=) alimenta o calendário sem trazer o histórico
 * inteiro.
 */
export async function GET(req: Request) {
  const sessao = await sessaoAtual();
  if (!sessao) return NextResponse.json({ erro: 'Não autenticado.' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const de = searchParams.get('de');
  const ate = searchParams.get('ate');
  const escopo = escopoDaLista(sessao, searchParams.get('autorId'));
  const cabecalhos = { 'cache-control': 'private, no-store' };

  // Demandas específicas (as que entraram na lista da pessoa sem terem sido alteradas).
  const pedidas = searchParams.get('ids');
  if (pedidas !== null) {
    const ids = pedidas.split(',').filter(Boolean).slice(0, 200);
    const demandas = await prisma.demanda.findMany({
      where: { AND: [escopo.where, { id: { in: ids } }] },
      include: INCLUDE_LISTA,
      orderBy: ORDEM_LISTA,
    });
    return NextResponse.json(demandas, { headers: cabecalhos });
  }

  // Recorte por mês: lista simples, sem diferença.
  if (de && ate) {
    const demandas = await prisma.demanda.findMany({
      where: { AND: [escopo.where, { prazo: { gte: diaParaDate(de), lte: diaParaDate(ate) } }] },
      include: INCLUDE_LISTA,
      orderBy: ORDEM_LISTA,
    });
    return NextResponse.json(demandas, { headers: cabecalhos });
  }

  // A marca vem antes dos dados: o que mudar no meio vem junto agora e de novo
  // na próxima vez (inofensivo), nunca fica para trás.
  const marca = searchParams.has('desde') ? await marcaDaLista(escopo.sql) : null;
  const desde = lerMarcaLista(searchParams.get('desde'));
  if (desde && marca) {
    if (mesmaMarca(desde, marca)) return NextResponse.json({ tipo: 'igual', marca }, { headers: cabecalhos });
    const mudancas = await mudancasNaLista(escopo, desde, marca);
    if (mudancas) return NextResponse.json({ tipo: 'mudancas', marca, ...mudancas }, { headers: cabecalhos });
  }

  const demandas = await prisma.demanda.findMany({ where: escopo.where, include: INCLUDE_LISTA, orderBy: ORDEM_LISTA });
  // Sem ?desde (telas abertas antes desta versão): a lista pura, como antes.
  if (!searchParams.has('desde')) return NextResponse.json(demandas, { headers: cabecalhos });
  return NextResponse.json({ tipo: 'inteira', marca, demandas }, { headers: cabecalhos });
}

export async function POST(req: Request) {
  const sessao = await sessaoAtual();
  if (!sessao) return NextResponse.json({ erro: 'Não autenticado.' }, { status: 401 });

  const corpo = await req.json().catch(() => null);
  if (!corpo) return NextResponse.json({ erro: 'JSON inválido.' }, { status: 400 });

  const titulo = String(corpo.titulo ?? '').trim();
  if (!titulo) return NextResponse.json({ erro: 'Informe o título da demanda.' }, { status: 400 });

  const prazo = String(corpo.prazo ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(prazo)) {
    return NextResponse.json({ erro: 'Informe um prazo válido.' }, { status: 400 });
  }

  // Início é opcional; quando vem, não pode ser depois da entrega.
  const inicio = String(corpo.inicio ?? '').trim();
  if (inicio && !/^\d{4}-\d{2}-\d{2}$/.test(inicio)) {
    return NextResponse.json({ erro: 'Informe uma data de início válida.' }, { status: 400 });
  }
  if (inicio && inicio > prazo) {
    return NextResponse.json(
      { erro: 'A data de início não pode ser depois da data de entrega.' },
      { status: 400 },
    );
  }

  // Um admin pode lançar em nome de outro analista; o analista, só para si.
  const autorId =
    sessao.perfil === 'ADMIN' && typeof corpo.autorId === 'string' && corpo.autorId
      ? corpo.autorId
      : sessao.sub;

  const demanda = await prisma.demanda.create({
    data: {
      titulo,
      descricao: String(corpo.descricao ?? '').trim() || null,
      solicitante: String(corpo.solicitante ?? '').trim() || null,
      categoria: String(corpo.categoria ?? '').trim() || null,
      prioridade: ehPrioridade(corpo.prioridade) ? corpo.prioridade : 'MEDIA',
      status: ehStatus(corpo.status) ? corpo.status : 'ABERTA',
      origem: ehOrigem(corpo.origem) ? corpo.origem : 'MANUAL',
      inicio: inicio ? diaParaDate(inicio) : null,
      prazo: diaParaDate(prazo),
      autorId,
    },
    include: {
      autor: { select: { id: true, nome: true, email: true, equipe: true } },
      recorrencia: { select: { id: true, frequencia: true, intervalo: true, diaDoMes: true, diasSemana: true, apenasDiasUteis: true, inicio: true, ativa: true } },
    },
  });

  await registrarAtividade(sessao.sub);
  // Lançada para outra pessoa: selo de "nova" para ela até abrir.
  if (autorId !== sessao.sub) {
    await registrarNovidades(demanda, [{ usuarioId: autorId, motivo: 'nova' }], { id: sessao.sub, nome: sessao.nome });
  }
  return NextResponse.json(demanda, { status: 201 });
}
