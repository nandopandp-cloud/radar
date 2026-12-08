import { NextResponse } from 'next/server';
import {
  MAXIMO_POR_ENVIO, TAMANHO_MAXIMO_DOCUMENTO, TAMANHO_MAXIMO_DOCUMENTO_TEXTO,
} from '@/lib/documentos';
import { acessoADocumentos, novaChaveDocumento } from '@/lib/documentos-servidor';
import { linkDeEnvio } from '@/lib/r2';

export const dynamic = 'force-dynamic';

/**
 * Links assinados para o navegador subir os arquivos direto no R2, sem passar
 * pela Vercel. Depois do envio, POST /api/documentos registra cada um na pasta.
 */
export async function POST(req: Request) {
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });
  // A pasta de destino é conferida no registro (POST /api/documentos); aqui
  // basta poder editar alguma.
  if (check.escopo && check.escopo.raizesEditaveis.size === 0) {
    return NextResponse.json({ erro: 'Você só tem acesso de leitura.' }, { status: 403 });
  }

  const corpo = await req.json().catch(() => null);
  const arquivos: unknown = corpo?.arquivos;
  if (!Array.isArray(arquivos) || arquivos.length === 0) {
    return NextResponse.json({ erro: 'Nenhum arquivo enviado.' }, { status: 400 });
  }
  if (arquivos.length > MAXIMO_POR_ENVIO) {
    return NextResponse.json(
      { erro: `Envie no máximo ${MAXIMO_POR_ENVIO} arquivos por vez.` },
      { status: 400 },
    );
  }

  const links = [];
  for (const a of arquivos) {
    const tamanho = Number(a?.tamanho);
    const nome = typeof a?.nome === 'string' ? a.nome : 'arquivo';
    // Arquivo de 0 bytes é válido: a área é o repositório da MSA, e qualquer
    // arquivo pode ser guardado.
    if (!Number.isInteger(tamanho) || tamanho < 0) {
      return NextResponse.json({ erro: `Tamanho inválido em "${nome}".` }, { status: 400 });
    }
    if (tamanho > TAMANHO_MAXIMO_DOCUMENTO) {
      return NextResponse.json(
        { erro: `"${nome}" passa de ${TAMANHO_MAXIMO_DOCUMENTO_TEXTO}.` },
        { status: 400 },
      );
    }
    const chave = novaChaveDocumento(check.sessao.sub);
    // Uma hora: arquivos grandes em conexão lenta levam mais que os 10 minutos dos anexos.
    links.push({ chave, url: await linkDeEnvio(chave, tamanho, 3600) });
  }
  return NextResponse.json(links);
}
