import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  apagarArquivosChat, avisarConversa, chavesDaConversa, CONVERSA_NAO_ENCONTRADA, conversasDe, idsDosParticipantes, mensagemDoSistema,
  negado, participacao, sessaoDoChat,
} from '@/lib/chat-servidor';
import { TAMANHO_MAXIMO_NOME_GRUPO } from '@/lib/chat';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const [ui] = await conversasDe(check.sessao.sub, [id], true);
  if (!ui) return negado(CONVERSA_NAO_ENCONTRADA);
  return NextResponse.json(ui);
}

/** Renomeia o grupo — só administrador. */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const eu = await participacao(id, check.sessao.sub);
  if (!eu) return negado(CONVERSA_NAO_ENCONTRADA);
  if (eu.conversa.tipo !== 'GRUPO' || !eu.administrador) {
    return NextResponse.json({ erro: 'Só um administrador do grupo pode renomeá-lo.' }, { status: 403 });
  }

  const corpo = await req.json().catch(() => null);
  const nome = String(corpo?.nome ?? '').trim().replace(/\s+/g, ' ');
  if (!nome) return NextResponse.json({ erro: 'Dê um nome ao grupo.' }, { status: 400 });
  if (nome.length > TAMANHO_MAXIMO_NOME_GRUPO) {
    return NextResponse.json({ erro: `O nome pode ter no máximo ${TAMANHO_MAXIMO_NOME_GRUPO} caracteres.` }, { status: 400 });
  }
  if (nome !== eu.conversa.nome) {
    await prisma.conversa.update({ where: { id }, data: { nome } });
    await mensagemDoSistema(id, `${check.sessao.nome} mudou o nome do grupo para "${nome}".`);
    await avisarConversa(await idsDosParticipantes(id), id);
  }
  const [ui] = await conversasDe(check.sessao.sub, [id]);
  return NextResponse.json(ui);
}

/** Apaga o grupo inteiro, com as mensagens — só administrador. */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const eu = await participacao(id, check.sessao.sub);
  if (!eu) return negado(CONVERSA_NAO_ENCONTRADA);
  if (eu.conversa.tipo !== 'GRUPO' || !eu.administrador) {
    return NextResponse.json({ erro: 'Só um administrador do grupo pode apagá-lo.' }, { status: 403 });
  }
  const todos = await idsDosParticipantes(id);
  const chaves = await chavesDaConversa(id);
  await prisma.conversa.delete({ where: { id } });
  await apagarArquivosChat(chaves);
  await avisarConversa(todos, id);
  return NextResponse.json({ ok: true });
}
