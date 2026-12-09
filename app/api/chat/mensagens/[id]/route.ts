import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  soMencoesDaConversa,
  apagarArquivosChat, avisar, idsDosParticipantes, mensagemUI, negado, participacao, SELECAO_MENSAGEM,
  sessaoDoChat,
} from '@/lib/chat-servidor';
import { EVENTO_MENSAGEM, limparTexto, TAMANHO_MAXIMO_MENSAGEM } from '@/lib/chat';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** A mensagem, se for de quem pede e ele ainda estiver na conversa. */
async function minhaMensagem(id: string, usuarioId: string) {
  const m = await prisma.mensagem.findUnique({
    where: { id },
    select: { conversaId: true, autorId: true, tipo: true, apagadaEm: true, arquivoChave: true, audioDuracao: true },
  });
  if (!m || m.autorId !== usuarioId || m.tipo !== 'TEXTO') return null;
  if (!(await participacao(m.conversaId, usuarioId))) return null;
  return m;
}

/** Edita o texto de uma mensagem própria. */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const m = await minhaMensagem(id, check.sessao.sub);
  if (!m) return NextResponse.json({ erro: 'Você só pode editar as suas mensagens.' }, { status: 403 });
  if (m.apagadaEm) return NextResponse.json({ erro: 'Esta mensagem foi apagada.' }, { status: 409 });

  const corpo = await req.json().catch(() => null);
  const texto = await soMencoesDaConversa(limparTexto(corpo?.texto), m.conversaId);
  // Num arquivo, o texto é legenda e pode sair; áudio gravado não tem legenda.
  if (m.audioDuracao !== null) return NextResponse.json({ erro: 'Áudio não se edita.' }, { status: 409 });
  if (!texto && !m.arquivoChave) return NextResponse.json({ erro: 'A mensagem não pode ficar vazia.' }, { status: 400 });
  if (texto.length > TAMANHO_MAXIMO_MENSAGEM) {
    return NextResponse.json({ erro: `A mensagem pode ter no máximo ${TAMANHO_MAXIMO_MENSAGEM} caracteres.` }, { status: 400 });
  }
  const atual = await prisma.mensagem.update({
    where: { id },
    data: { texto, editadaEm: new Date() },
    select: SELECAO_MENSAGEM,
  });
  const ui = mensagemUI(atual);
  await avisar(await idsDosParticipantes(m.conversaId), EVENTO_MENSAGEM, { conversaId: m.conversaId, mensagem: ui });
  return NextResponse.json(ui);
}

/** Apaga uma mensagem própria: o texto some e fica "mensagem apagada". */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const m = await minhaMensagem(id, check.sessao.sub);
  if (!m) return NextResponse.json({ erro: 'Você só pode apagar as suas mensagens.' }, { status: 403 });

  const atual = await prisma.mensagem.update({
    where: { id },
    // O texto sai do banco de verdade, não só da tela.
    data: {
      texto: '',
      apagadaEm: m.apagadaEm ?? new Date(),
      arquivoChave: null, arquivoNome: null, arquivoTipo: null, arquivoTamanho: null, audioDuracao: null,
      reacoes: { deleteMany: {} },
    },
    select: SELECAO_MENSAGEM,
  });
  // O arquivo também sai do armazenamento, não só da tela.
  if (m.arquivoChave) await apagarArquivosChat([m.arquivoChave]);
  const ui = mensagemUI(atual);
  await avisar(await idsDosParticipantes(m.conversaId), EVENTO_MENSAGEM, { conversaId: m.conversaId, mensagem: ui });
  return NextResponse.json(ui);
}
