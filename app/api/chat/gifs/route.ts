import { NextResponse } from 'next/server';
import { negado, sessaoDoChat } from '@/lib/chat-servidor';
import type { GifChat } from '@/lib/chat';

export const dynamic = 'force-dynamic';

/**
 * Busca de GIFs no GIPHY (o Tenor, do Google, fechou a API em 2026). A chave
 * fica só no servidor (GIPHY_API_KEY); o navegador nunca a vê. A chave gratuita
 * tem limite de chamadas por hora, então cada busca fica guardada por uma hora
 * e vale para a equipe toda.
 *
 * GET ?q=texto (vazio = em alta) &pos=0
 */

type Resultado = { gifs: (GifChat & { previa: string })[]; proxima: number | null };

const CACHE_MS = 60 * 60 * 1000;
const MAXIMO_NO_CACHE = 300;
const POR_PAGINA = 24;
const cache = new Map<string, { em: number; dados: Resultado }>();

type ImagemGiphy = { url?: string; webp?: string; width?: string; height?: string };
type GifGiphy = {
  id: string;
  title?: string;
  images?: { fixed_height?: ImagemGiphy; fixed_width_small?: ImagemGiphy; fixed_width?: ImagemGiphy };
};

export async function GET(req: Request) {
  const check = await sessaoDoChat();
  if (!('ok' in check)) return negado(check);
  const chave = process.env.GIPHY_API_KEY?.trim();
  if (!chave) return NextResponse.json({ erro: 'Os GIFs ainda não foram configurados no Radar.' }, { status: 503 });

  const url = new URL(req.url);
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 50).toLocaleLowerCase('pt-BR');
  const pos = Math.max(0, Math.min(Number(url.searchParams.get('pos')) || 0, 200));
  const chaveCache = `${q}|${pos}`;
  const guardado = cache.get(chaveCache);
  if (guardado && Date.now() - guardado.em < CACHE_MS) return NextResponse.json(guardado.dados);

  const api = new URL(q ? 'https://api.giphy.com/v1/gifs/search' : 'https://api.giphy.com/v1/gifs/trending');
  api.searchParams.set('api_key', chave);
  api.searchParams.set('limit', String(POR_PAGINA));
  api.searchParams.set('offset', String(pos));
  // Ambiente de trabalho: só o que é adequado para todos.
  api.searchParams.set('rating', 'g');
  if (q) { api.searchParams.set('q', q); api.searchParams.set('lang', 'pt'); }

  const res = await fetch(api, { cache: 'no-store' }).catch(() => null);
  if (!res?.ok) {
    console.error('[chat] GIPHY respondeu', res?.status);
    const erro = res?.status === 429
      ? 'Muitas buscas de GIF nesta hora. Tente de novo daqui a pouco.'
      : 'Não foi possível buscar GIFs agora.';
    return NextResponse.json({ erro }, { status: 502 });
  }
  const corpo = await res.json().catch(() => null) as { data?: GifGiphy[]; pagination?: { total_count?: number } } | null;
  const gifs: Resultado['gifs'] = [];
  for (const g of corpo?.data ?? []) {
    const grande = g.images?.fixed_height;
    const pequeno = g.images?.fixed_width_small ?? g.images?.fixed_width ?? grande;
    const endereco = grande?.webp || grande?.url;
    if (!endereco || !grande?.width || !grande?.height) continue;
    gifs.push({
      id: g.id,
      url: endereco,
      largura: Number(grande.width),
      altura: Number(grande.height),
      titulo: (g.title ?? '').slice(0, 140),
      previa: pequeno?.webp || pequeno?.url || endereco,
    });
  }
  const total = corpo?.pagination?.total_count ?? 0;
  const dados: Resultado = { gifs, proxima: pos + POR_PAGINA < Math.min(total, 200) ? pos + POR_PAGINA : null };
  if (cache.size >= MAXIMO_NO_CACHE) cache.delete(cache.keys().next().value!);
  cache.set(chaveCache, { em: Date.now(), dados });
  return NextResponse.json(dados);
}
