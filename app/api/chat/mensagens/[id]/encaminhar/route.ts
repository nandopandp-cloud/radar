import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  apagarArquivosChat, avisar, conversaDiretaCom, copiarArquivoChat, idsDosParticipantes, mensagemUI, negado,
  participacao, registrarNaConversa, SELECAO_MENSAGEM, sessaoDoChat,
} from '@/lib/chat-servidor';
import { EVENTO_MENSAGEM, MAXIMO_DESTINOS_ENCAMINHAR, type MensagemUI } from '@/lib/chat';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

const ids = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0))] : [];

/**
 * Encaminha uma mensagem para outras conversas: `{ conversas: [...] }` (onde a
 * pessoa já está) e/ou `{ pessoas: [...] }` (conversa direta, criada se
 * preciso). Cada destino ganha uma mensagem nova marcada como encaminhada,
 * com a própria cópia do arquivo.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const eu = check.sessao.sub;

  const corpo = await req.json().catch(() => null);
  const conversas = ids(corpo?.conversas);
  const pessoas = ids(corpo?.pessoas);
  if (conversas.length + pessoas.length === 0) {
    return NextResponse.json({ erro: 'Escolha para quem encaminhar.' }, { status: 400 });
  }
  if (conversas.length + pessoas.length > MAXIMO_DESTINOS_ENCAMINHAR) {
    return NextResponse.json({ erro: `Dá para encaminhar para no máximo ${MAXIMO_DESTINOS_ENCAMINHAR} conversas de uma vez.` }, { status: 400 });
  }

  const original = await prisma.mensagem.findUnique({
    where: { id },
    select: {
      conversaId: true, tipo: true, apagadaEm: true, texto: true,
      arquivoChave: true, arquivoNome: true, arquivoTipo: true, arquivoTamanho: true, audioDuracao: true,
    },
  });
  // Só encaminha quem enxerga a mensagem.
  if (!original || !(await participacao(original.conversaId, eu))) {
    return NextResponse.json({ erro: 'Mensagem não encontrada.' }, { status: 404 });
  }
  if (original.tipo !== 'TEXTO' || original.apagadaEm) {
    return NextResponse.json({ erro: 'Esta mensagem não pode ser encaminhada.' }, { status: 409 });
  }

  // Os destinos: conversas em que estou (direta só se a outra pessoa seguir ativa) e diretas com as pessoas escolhidas.
  const destinos = new Set<string>();
  const recusados: string[] = [];
  for (const c of conversas) {
    const p = await participacao(c, eu);
    if (!p) { recusados.push(c); continue; }
    if (p.conversa.tipo === 'DIRETA') {
      const outro = await prisma.participanteConversa.findFirst({
        where: { conversaId: c, usuarioId: { not: eu } },
        select: { usuario: { select: { ativo: true } } },
      });
      if (!outro?.usuario.ativo) { recusados.push(c); continue; }
    }
    destinos.add(c);
  }
  for (const pessoa of pessoas) {
    const c = await conversaDiretaCom(eu, pessoa);
    if (c) destinos.add(c); else recusados.push(pessoa);
  }
  if (destinos.size === 0) {
    return NextResponse.json({ erro: 'Nenhuma das conversas escolhidas pode receber a mensagem.' }, { status: 400 });
  }

  const enviadas: { conversaId: string; mensagem: MensagemUI }[] = [];
  for (const conversaId of destinos) {
    let chave: string | null = null;
    try {
      if (original.arquivoChave) chave = await copiarArquivoChat(original.arquivoChave, conversaId, eu);
      const m = await prisma.mensagem.create({
        data: {
          conversaId,
          autorId: eu,
          texto: original.texto,
          encaminhada: true,
          ...(chave ? {
            arquivoChave: chave,
            arquivoNome: original.arquivoNome,
            arquivoTipo: original.arquivoTipo,
            arquivoTamanho: original.arquivoTamanho,
            audioDuracao: original.audioDuracao,
          } : {}),
        },
        select: SELECAO_MENSAGEM,
      });
      await registrarNaConversa(conversaId, eu, m.criadaEm);
      const ui = mensagemUI(m);
      await avisar(await idsDosParticipantes(conversaId), EVENTO_MENSAGEM, { conversaId, mensagem: ui });
      enviadas.push({ conversaId, mensagem: ui });
    } catch (e) {
      console.error('[chat] falha ao encaminhar:', e);
      if (chave) await apagarArquivosChat([chave]);
      recusados.push(conversaId);
    }
  }
  if (enviadas.length === 0) {
    return NextResponse.json({ erro: 'Não foi possível encaminhar. Tente de novo.' }, { status: 502 });
  }
  return NextResponse.json({ enviadas, falharam: recusados.length }, { status: 201 });
}
