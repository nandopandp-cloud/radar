import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { TAMANHO_MAXIMO, TAMANHO_MAXIMO_TEXTO } from '@/lib/anexos';
import { CONVERSA_NAO_ENCONTRADA, negado, novaChaveChat, participacao, sessaoDoChat } from '@/lib/chat-servidor';
import { MAXIMO_ARQUIVOS_POR_ENVIO } from '@/lib/chat';
import { linkDeEnvio } from '@/lib/r2';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * Links para o navegador subir arquivos e áudios direto no R2, sem passar
 * pela Vercel. Depois de subir, o envio da mensagem confere o que chegou.
 * Corpo: { arquivos: [{ nome, tamanho }] }.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const eu = await participacao(id, check.sessao.sub);
  if (!eu) return negado(CONVERSA_NAO_ENCONTRADA);

  if (eu.conversa.tipo === 'DIRETA') {
    const outro = await prisma.participanteConversa.findFirst({
      where: { conversaId: id, usuarioId: { not: check.sessao.sub } },
      select: { usuario: { select: { ativo: true } } },
    });
    if (!outro?.usuario.ativo) {
      return NextResponse.json({ erro: 'Esta pessoa não está mais ativa no Radar.' }, { status: 409 });
    }
  }

  const corpo = await req.json().catch(() => null);
  const arquivos: unknown = corpo?.arquivos;
  if (!Array.isArray(arquivos) || arquivos.length === 0) {
    return NextResponse.json({ erro: 'Nenhum arquivo enviado.' }, { status: 400 });
  }
  if (arquivos.length > MAXIMO_ARQUIVOS_POR_ENVIO) {
    return NextResponse.json({ erro: `Envie no máximo ${MAXIMO_ARQUIVOS_POR_ENVIO} arquivos de cada vez.` }, { status: 400 });
  }

  const links = [];
  for (const a of arquivos) {
    const tamanho = Number(a?.tamanho);
    const nome = typeof a?.nome === 'string' ? a.nome : 'arquivo';
    if (!Number.isInteger(tamanho) || tamanho <= 0) {
      return NextResponse.json({ erro: `"${nome}" está vazio.` }, { status: 400 });
    }
    if (tamanho > TAMANHO_MAXIMO) {
      return NextResponse.json({ erro: `"${nome}" passa de ${TAMANHO_MAXIMO_TEXTO}. Envie um arquivo menor.` }, { status: 400 });
    }
    const chave = novaChaveChat(id, check.sessao.sub);
    links.push({ chave, url: await linkDeEnvio(chave, tamanho) });
  }
  return NextResponse.json(links);
}
