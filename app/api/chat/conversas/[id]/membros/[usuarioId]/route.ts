import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  apagarArquivosChat, avisarConversa, chavesDaConversa, CONVERSA_NAO_ENCONTRADA, conversasDe, idsDosParticipantes, mensagemDoSistema,
  negado, participacao, sessaoDoChat,
} from '@/lib/chat-servidor';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string; usuarioId: string }> };

/** Torna (ou deixa de tornar) alguém administrador do grupo. Corpo: { administrador: boolean }. */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id, usuarioId } = await params;
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const eu = await participacao(id, check.sessao.sub);
  if (!eu) return negado(CONVERSA_NAO_ENCONTRADA);
  if (eu.conversa.tipo !== 'GRUPO' || !eu.administrador) {
    return NextResponse.json({ erro: 'Só um administrador do grupo pode mudar isso.' }, { status: 403 });
  }
  const corpo = await req.json().catch(() => null);
  if (typeof corpo?.administrador !== 'boolean') return NextResponse.json({ erro: 'Pedido inválido.' }, { status: 400 });

  const alvo = await prisma.participanteConversa.findUnique({
    where: { conversaId_usuarioId: { conversaId: id, usuarioId } },
    select: { administrador: true, usuario: { select: { nome: true } } },
  });
  if (!alvo) return NextResponse.json({ erro: 'Esta pessoa não está no grupo.' }, { status: 404 });

  if (!corpo.administrador) {
    const admins = await prisma.participanteConversa.count({ where: { conversaId: id, administrador: true } });
    if (alvo.administrador && admins <= 1) {
      return NextResponse.json({ erro: 'O grupo precisa de pelo menos um administrador.' }, { status: 409 });
    }
  }
  if (alvo.administrador !== corpo.administrador) {
    await prisma.participanteConversa.update({
      where: { conversaId_usuarioId: { conversaId: id, usuarioId } },
      data: { administrador: corpo.administrador },
    });
    await mensagemDoSistema(
      id,
      corpo.administrador
        ? `${check.sessao.nome} tornou ${alvo.usuario.nome} administrador(a) do grupo.`
        : `${alvo.usuario.nome} deixou de ser administrador(a) do grupo.`,
    );
    await avisarConversa(await idsDosParticipantes(id), id);
  }
  const [ui] = await conversasDe(check.sessao.sub, [id]);
  return NextResponse.json(ui);
}

/**
 * Tira alguém do grupo. Administrador remove qualquer pessoa; qualquer membro
 * pode remover a si mesmo (sair). Se sair o último administrador, quem está há
 * mais tempo no grupo assume; se sair o último membro, o grupo é apagado.
 */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id, usuarioId } = await params;
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const eu = await participacao(id, check.sessao.sub);
  if (!eu) return negado(CONVERSA_NAO_ENCONTRADA);
  if (eu.conversa.tipo !== 'GRUPO') {
    return NextResponse.json({ erro: 'Conversas diretas não têm membros para remover.' }, { status: 400 });
  }
  const saindo = usuarioId === check.sessao.sub;
  if (!saindo && !eu.administrador) {
    return NextResponse.json({ erro: 'Só um administrador do grupo pode remover pessoas.' }, { status: 403 });
  }

  const alvo = await prisma.participanteConversa.findUnique({
    where: { conversaId_usuarioId: { conversaId: id, usuarioId } },
    select: { usuario: { select: { nome: true } } },
  });
  if (!alvo) return NextResponse.json({ erro: 'Esta pessoa não está no grupo.' }, { status: 404 });

  await prisma.participanteConversa.delete({ where: { conversaId_usuarioId: { conversaId: id, usuarioId } } });

  const restantes = await prisma.participanteConversa.findMany({
    where: { conversaId: id },
    orderBy: { entrouEm: 'asc' },
    select: { usuarioId: true, administrador: true, usuario: { select: { nome: true } } },
  });
  if (restantes.length === 0) {
    const chaves = await chavesDaConversa(id);
    await prisma.conversa.delete({ where: { id } });
    await apagarArquivosChat(chaves);
    await avisarConversa([usuarioId], id);
    return NextResponse.json({ ok: true, apagado: true });
  }

  await mensagemDoSistema(
    id,
    saindo ? `${alvo.usuario.nome} saiu do grupo.` : `${check.sessao.nome} removeu ${alvo.usuario.nome}.`,
  );
  if (!restantes.some((r) => r.administrador)) {
    const novo = restantes[0];
    await prisma.participanteConversa.update({
      where: { conversaId_usuarioId: { conversaId: id, usuarioId: novo.usuarioId } },
      data: { administrador: true },
    });
    await mensagemDoSistema(id, `${novo.usuario.nome} agora é administrador(a) do grupo.`);
  }
  await avisarConversa([...restantes.map((r) => r.usuarioId), usuarioId], id);

  if (saindo) return NextResponse.json({ ok: true });
  const [ui] = await conversasDe(check.sessao.sub, [id]);
  return NextResponse.json(ui);
}
