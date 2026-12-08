import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  apagarArquivosChat, avisar, conversaDiretaCom, copiarArquivoChat, idsDosParticipantes, mensagemUI, negado,
  participacao, registrarNaConversa, SELECAO_MENSAGEM, sessaoDoChat,
} from '@/lib/chat-servidor';
import {
  chamadaValida, EVENTO_MENSAGEM, gifValido, MAXIMO_DESTINOS_ENCAMINHAR, MAXIMO_MENSAGENS_ENCAMINHAR, type MensagemUI,
} from '@/lib/chat';

export const dynamic = 'force-dynamic';

const ids = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0))] : [];

/**
 * Encaminha uma ou várias mensagens (`mensagens: [...]`, todas de conversas em
 * que a pessoa está) para outras conversas: `conversas: [...]` (onde ela já
 * está) e/ou `pessoas: [...]` (conversa direta, criada se preciso). Cada
 * destino recebe as mensagens na ordem original, marcadas como encaminhadas,
 * cada arquivo com a própria cópia.
 */
export async function POST(req: Request) {
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const eu = check.sessao.sub;

  const corpo = await req.json().catch(() => null);
  const pedidas = ids(corpo?.mensagens);
  const conversas = ids(corpo?.conversas);
  const pessoas = ids(corpo?.pessoas);
  if (pedidas.length === 0) return NextResponse.json({ erro: 'Escolha o que encaminhar.' }, { status: 400 });
  if (pedidas.length > MAXIMO_MENSAGENS_ENCAMINHAR) {
    return NextResponse.json({ erro: `Dá para encaminhar no máximo ${MAXIMO_MENSAGENS_ENCAMINHAR} mensagens de uma vez.` }, { status: 400 });
  }
  if (conversas.length + pessoas.length === 0) {
    return NextResponse.json({ erro: 'Escolha para quem encaminhar.' }, { status: 400 });
  }
  if (conversas.length + pessoas.length > MAXIMO_DESTINOS_ENCAMINHAR) {
    return NextResponse.json({ erro: `Dá para encaminhar para no máximo ${MAXIMO_DESTINOS_ENCAMINHAR} conversas de uma vez.` }, { status: 400 });
  }

  const achadas = await prisma.mensagem.findMany({
    where: { id: { in: pedidas } },
    orderBy: { criadaEm: 'asc' },
    select: {
      id: true, conversaId: true, tipo: true, apagadaEm: true, texto: true,
      arquivoChave: true, arquivoNome: true, arquivoTipo: true, arquivoTamanho: true, audioDuracao: true, gif: true, chamada: true,
    },
  });
  // Só encaminha o que a pessoa enxerga; mensagem de sistema ou apagada fica de fora.
  const conversasDeOrigem = [...new Set(achadas.map((m) => m.conversaId))];
  const permitidas = new Set<string>();
  for (const c of conversasDeOrigem) if (await participacao(c, eu)) permitidas.add(c);
  if (achadas.length !== pedidas.length || achadas.some((m) => !permitidas.has(m.conversaId))) {
    return NextResponse.json({ erro: 'Mensagem não encontrada.' }, { status: 404 });
  }
  const originais = achadas.filter((m) => m.tipo === 'TEXTO' && !m.apagadaEm);
  if (originais.length === 0) {
    return NextResponse.json({ erro: 'Estas mensagens não podem ser encaminhadas.' }, { status: 409 });
  }

  // Os destinos: conversas em que estou (direta só se a outra pessoa seguir ativa) e diretas com as pessoas escolhidas.
  const destinos = new Set<string>();
  let recusados = 0;
  for (const c of conversas) {
    const p = await participacao(c, eu);
    if (!p) { recusados++; continue; }
    if (p.conversa.tipo === 'DIRETA') {
      const outro = await prisma.participanteConversa.findFirst({
        where: { conversaId: c, usuarioId: { not: eu } },
        select: { usuario: { select: { ativo: true } } },
      });
      if (!outro?.usuario.ativo) { recusados++; continue; }
    }
    destinos.add(c);
  }
  for (const pessoa of pessoas) {
    const c = await conversaDiretaCom(eu, pessoa);
    if (c) destinos.add(c); else recusados++;
  }
  if (destinos.size === 0) {
    return NextResponse.json({ erro: 'Nenhuma das conversas escolhidas pode receber as mensagens.' }, { status: 400 });
  }

  const enviadas: { conversaId: string; mensagem: MensagemUI }[] = [];
  let falharamMensagens = 0;
  for (const conversaId of destinos) {
    const daqui: MensagemUI[] = [];
    for (const original of originais) {
      let chave: string | null = null;
      try {
        if (original.arquivoChave) chave = await copiarArquivoChat(original.arquivoChave, conversaId, eu);
        const m = await prisma.mensagem.create({
          data: {
            conversaId,
            autorId: eu,
            texto: original.texto,
            encaminhada: true,
            ...(gifValido(original.gif) ? { gif: gifValido(original.gif)! } : {}),
            ...(chamadaValida(original.chamada) ? { chamada: chamadaValida(original.chamada)! } : {}),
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
        daqui.push(mensagemUI(m));
      } catch (e) {
        console.error('[chat] falha ao encaminhar:', e);
        if (chave) await apagarArquivosChat([chave]);
        falharamMensagens++;
      }
    }
    if (daqui.length === 0) { recusados++; continue; }
    const ultima = daqui[daqui.length - 1];
    await registrarNaConversa(conversaId, eu, new Date(ultima.criadaEm));
    // Uma só mensagem vai inteira no aviso; várias, só o aviso (as telas buscam o que mudou).
    await avisar(await idsDosParticipantes(conversaId), EVENTO_MENSAGEM,
      daqui.length === 1 ? { conversaId, mensagem: ultima } : { conversaId });
    for (const mensagem of daqui) enviadas.push({ conversaId, mensagem });
  }
  if (enviadas.length === 0) {
    return NextResponse.json({ erro: 'Não foi possível encaminhar. Tente de novo.' }, { status: 502 });
  }
  return NextResponse.json({ enviadas, falharam: recusados, mensagensQueFalharam: falharamMensagens }, { status: 201 });
}
