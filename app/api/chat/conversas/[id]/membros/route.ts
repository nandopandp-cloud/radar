import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  avisarConversa, CONVERSA_NAO_ENCONTRADA, conversasDe, idsDosParticipantes, mensagemDoSistema,
  negado, participacao, sessaoDoChat,
} from '@/lib/chat-servidor';
import { MAXIMO_MEMBROS_GRUPO } from '@/lib/chat';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** Adiciona pessoas ao grupo — só administrador. Corpo: { usuarioIds: [ids] }. */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const eu = await participacao(id, check.sessao.sub);
  if (!eu) return negado(CONVERSA_NAO_ENCONTRADA);
  if (eu.conversa.tipo !== 'GRUPO' || !eu.administrador) {
    return NextResponse.json({ erro: 'Só um administrador do grupo pode adicionar pessoas.' }, { status: 403 });
  }

  const corpo = await req.json().catch(() => null);
  const pedidos: string[] = Array.isArray(corpo?.usuarioIds)
    ? [...new Set<string>(corpo.usuarioIds.filter((u: unknown): u is string => typeof u === 'string'))]
    : [];
  const jaEstao = new Set(await idsDosParticipantes(id));
  const novos = await prisma.usuario.findMany({
    where: { id: { in: pedidos.filter((p) => !jaEstao.has(p)) }, ativo: true },
    orderBy: { nome: 'asc' },
    select: { id: true, nome: true },
  });
  if (novos.length === 0) return NextResponse.json({ erro: 'Escolha alguém que ainda não está no grupo.' }, { status: 400 });
  if (jaEstao.size + novos.length > MAXIMO_MEMBROS_GRUPO) {
    return NextResponse.json({ erro: `Um grupo pode ter no máximo ${MAXIMO_MEMBROS_GRUPO} pessoas.` }, { status: 400 });
  }

  await prisma.participanteConversa.createMany({
    data: novos.map((u) => ({ conversaId: id, usuarioId: u.id })),
    skipDuplicates: true,
  });
  await mensagemDoSistema(id, `${check.sessao.nome} adicionou ${juntarNomes(novos.map((u) => u.nome))}.`);
  await avisarConversa(await idsDosParticipantes(id), id);
  const [ui] = await conversasDe(check.sessao.sub, [id]);
  return NextResponse.json(ui);
}

function juntarNomes(nomes: string[]): string {
  return nomes.length <= 1 ? nomes.join('') : `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}`;
}
