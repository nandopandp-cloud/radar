import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  soMencoesDaConversa,
  avisar, confirmarArquivoChat, CONVERSA_NAO_ENCONTRADA, idsDosParticipantes, mensagemUI, negado,
  participacao, SELECAO_MENSAGEM, sessaoDoChat, type ArquivoConfirmado,
} from '@/lib/chat-servidor';
import { chamadaValida, EVENTO_MENSAGEM, gifValido, limparTexto, MENSAGENS_POR_PAGINA, TAMANHO_MAXIMO_MENSAGEM } from '@/lib/chat';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * Mensagens da conversa, das mais novas para trás.
 * ?antes=<ISO> traz a página anterior; ?depois=<ISO> só o que chegou depois.
 * A resposta vem em ordem cronológica.
 */
export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const eu = await participacao(id, check.sessao.sub);
  if (!eu) return negado(CONVERSA_NAO_ENCONTRADA);
  // Apagada para mim: o que veio até ali não volta.
  const depoisDaLimpeza = eu.limpaAte ? { criadaEm: { gt: eu.limpaAte } } : {};

  const url = new URL(req.url);
  const antes = dataValida(url.searchParams.get('antes'));
  const depois = dataValida(url.searchParams.get('depois'));

  if (depois) {
    const novas = await prisma.mensagem.findMany({
      where: {
        conversaId: id,
        OR: [{ criadaEm: { gt: depois } }, { editadaEm: { gt: depois } }, { apagadaEm: { gt: depois } }],
        AND: [depoisDaLimpeza],
      },
      orderBy: { criadaEm: 'asc' },
      take: 200,
      select: SELECAO_MENSAGEM,
    });
    return NextResponse.json({ mensagens: novas.map(mensagemUI), temMais: false });
  }

  const pagina = await prisma.mensagem.findMany({
    where: { conversaId: id, AND: [antes ? { criadaEm: { lt: antes } } : {}, depoisDaLimpeza] },
    orderBy: { criadaEm: 'desc' },
    take: MENSAGENS_POR_PAGINA + 1,
    select: SELECAO_MENSAGEM,
  });
  const temMais = pagina.length > MENSAGENS_POR_PAGINA;
  return NextResponse.json({
    mensagens: pagina.slice(0, MENSAGENS_POR_PAGINA).reverse().map(mensagemUI),
    temMais,
  });
}

export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const eu = await participacao(id, check.sessao.sub);
  if (!eu) return negado(CONVERSA_NAO_ENCONTRADA);

  const corpo = await req.json().catch(() => null);
  const texto = await soMencoesDaConversa(limparTexto(corpo?.texto), id);
  const comArquivo = corpo?.arquivo !== undefined && corpo?.arquivo !== null;
  const gif = corpo?.gif ? gifValido(corpo.gif) : null;
  if (corpo?.gif && !gif) return NextResponse.json({ erro: 'GIF inválido.' }, { status: 400 });
  if (gif && comArquivo) return NextResponse.json({ erro: 'Mande o GIF numa mensagem separada.' }, { status: 400 });
  const chamada = corpo?.chamada ? chamadaValida(corpo.chamada) : null;
  if (corpo?.chamada && !chamada) return NextResponse.json({ erro: 'Link de chamada inválido.' }, { status: 400 });
  if (!texto && !comArquivo && !gif && !chamada) return NextResponse.json({ erro: 'Escreva algo antes de enviar.' }, { status: 400 });
  if (texto.length > TAMANHO_MAXIMO_MENSAGEM) {
    return NextResponse.json({ erro: `A mensagem pode ter no máximo ${TAMANHO_MAXIMO_MENSAGEM} caracteres.` }, { status: 400 });
  }

  if (eu.conversa.tipo === 'DIRETA') {
    const outro = await prisma.participanteConversa.findFirst({
      where: { conversaId: id, usuarioId: { not: check.sessao.sub } },
      select: { usuario: { select: { ativo: true } } },
    });
    if (!outro?.usuario.ativo) {
      return NextResponse.json({ erro: 'Esta pessoa não está mais ativa no Radar.' }, { status: 409 });
    }
  }

  let arquivo: ArquivoConfirmado | null = null;
  if (comArquivo) {
    const r = await confirmarArquivoChat(corpo.arquivo, id, check.sessao.sub);
    if (!r.ok) return NextResponse.json({ erro: r.erro }, { status: 400 });
    // A mesma chave não vira duas mensagens (reenvio de uma requisição repetida).
    if (await prisma.mensagem.findFirst({ where: { arquivoChave: r.valor.chave }, select: { id: true } })) {
      return NextResponse.json({ erro: 'Este arquivo já foi enviado.' }, { status: 409 });
    }
    arquivo = r.valor;
  }

  // Resposta: só a uma mensagem de verdade desta mesma conversa.
  let respostaAId: string | null = null;
  if (typeof corpo?.respostaAId === 'string' && corpo.respostaAId) {
    const original = await prisma.mensagem.findUnique({
      where: { id: corpo.respostaAId },
      select: { conversaId: true, tipo: true },
    });
    if (!original || original.conversaId !== id || original.tipo !== 'TEXTO') {
      return NextResponse.json({ erro: 'A mensagem respondida não está nesta conversa.' }, { status: 400 });
    }
    respostaAId = corpo.respostaAId;
  }

  const m = await prisma.mensagem.create({
    data: {
      conversaId: id,
      autorId: check.sessao.sub,
      texto: gif || chamada ? '' : texto,
      respostaAId,
      ...(gif ? { gif } : {}),
      ...(chamada ? { chamada } : {}),
      ...(arquivo ? {
        arquivoChave: arquivo.chave,
        arquivoNome: arquivo.nome,
        arquivoTipo: arquivo.tipo,
        arquivoTamanho: arquivo.tamanho,
        audioDuracao: arquivo.duracao,
      } : {}),
    },
    select: SELECAO_MENSAGEM,
  });
  await prisma.$transaction([
    prisma.conversa.update({ where: { id }, data: { ultimaEm: m.criadaEm } }),
    // Quem escreve já leu tudo até aqui.
    prisma.participanteConversa.update({
      where: { conversaId_usuarioId: { conversaId: id, usuarioId: check.sessao.sub } },
      data: { lidaAte: m.criadaEm },
    }),
  ]);

  const ui = mensagemUI(m);
  await avisar(await idsDosParticipantes(id), EVENTO_MENSAGEM, { conversaId: id, mensagem: ui });
  return NextResponse.json(ui, { status: 201 });
}

function dataValida(v: string | null): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}
