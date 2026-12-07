import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { disposicaoComNome, ehTipoPerigoso } from '@/lib/anexos';
import { negado, participacao, sessaoDoChat } from '@/lib/chat-servidor';
import { linkDeLeitura } from '@/lib/r2';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ mensagemId: string }> };

/**
 * O arquivo de uma mensagem: confere se quem pede está na conversa e
 * redireciona para um link curto do R2. ?baixar=1 força o download.
 */
export async function GET(req: Request, { params }: Ctx) {
  const { mensagemId } = await params;
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);

  const m = await prisma.mensagem.findUnique({
    where: { id: mensagemId },
    select: { conversaId: true, arquivoChave: true, arquivoNome: true, arquivoTipo: true, apagadaEm: true },
  });
  if (!m || !m.arquivoChave || m.apagadaEm || !(await participacao(m.conversaId, check.sessao.sub))) {
    return negado({ erro: 'Arquivo não encontrado.', codigo: 404 });
  }

  const tipo = m.arquivoTipo ?? 'application/octet-stream';
  const perigoso = ehTipoPerigoso(tipo);
  const baixar = new URL(req.url).searchParams.get('baixar') === '1';
  const url = await linkDeLeitura(m.arquivoChave, {
    tipo: perigoso ? 'application/octet-stream' : tipo,
    disposicao: disposicaoComNome(baixar || perigoso ? 'attachment' : 'inline', m.arquivoNome ?? 'arquivo'),
  }, 600);

  const resposta = NextResponse.redirect(url, 302);
  // Imagens e áudios da conversa são pedidos de novo a cada rolagem: o
  // navegador reaproveita o redirecionamento enquanto o link do R2 vale.
  resposta.headers.set('cache-control', 'private, max-age=480');
  return resposta;
}
