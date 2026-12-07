'use client';

import { useEffect, useRef, useState } from 'react';
import { IconeBusca } from '@/components/icones';
import type { GifChat } from '@/lib/chat';

type GifDaBusca = GifChat & { previa: string };

/**
 * Busca de GIFs (GIPHY), em cima do campo de escrever. Sem texto, mostra os
 * em alta; ao digitar, busca depois de uma pausa curta. Clicar manda o GIF.
 */
export function SeletorGif({ aoEscolher, aoFechar }: { aoEscolher: (g: GifChat) => void; aoFechar: () => void }) {
  const [busca, setBusca] = useState('');
  const [gifs, setGifs] = useState<GifDaBusca[] | null>(null);
  const [proxima, setProxima] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  const pedido = useRef(0);

  async function buscar(q: string, pos: number) {
    const meu = ++pedido.current;
    setCarregando(true);
    const res = await fetch(`/api/chat/gifs?q=${encodeURIComponent(q)}&pos=${pos}`).catch(() => null);
    const dados = await res?.json().catch(() => null);
    if (meu !== pedido.current) return; // chegou depois de outra busca: descarta
    setCarregando(false);
    if (!res?.ok || !dados?.gifs) {
      setErro(dados?.erro ?? 'Não foi possível buscar GIFs agora.');
      if (pos === 0) setGifs([]);
      return;
    }
    setErro(null);
    setGifs((atual) => (pos === 0 ? dados.gifs : [...(atual ?? []), ...dados.gifs]));
    setProxima(dados.proxima);
  }

  /* Busca com uma pausa curta depois de parar de digitar (poupa a cota do GIPHY). */
  useEffect(() => {
    const t = setTimeout(() => { void buscar(busca.trim(), 0); }, busca ? 450 : 0);
    return () => clearTimeout(t);
  }, [busca]);

  /* Fecha ao clicar fora ou com Esc. */
  useEffect(() => {
    const fora = (e: PointerEvent) => {
      const alvo = e.target as HTMLElement;
      if (!caixa.current?.contains(alvo) && !alvo.closest('.chat-gif-botao')) aoFechar();
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); aoFechar(); } };
    document.addEventListener('pointerdown', fora);
    document.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('pointerdown', fora);
      document.removeEventListener('keydown', esc, true);
    };
  }, [aoFechar]);

  return (
    <div className="chat-gifs" ref={caixa} role="dialog" aria-label="Escolher GIF">
      <div className="arq-busca chat-gifs-busca">
        <IconeBusca size={15} />
        <input
          className="entrada"
          placeholder="Buscar GIF…"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          autoFocus
          maxLength={50}
        />
      </div>
      <div className="chat-gifs-titulo">{busca.trim() ? 'Resultados' : 'Em alta'}</div>
      <div
        className="chat-gifs-grade"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (proxima !== null && !carregando && el.scrollTop + el.clientHeight > el.scrollHeight - 120) {
            void buscar(busca.trim(), proxima);
          }
        }}
      >
        {erro && (gifs?.length ?? 0) === 0 ? (
          <p className="chat-gifs-aviso">{erro}</p>
        ) : gifs === null ? (
          <p className="chat-gifs-aviso">Carregando…</p>
        ) : gifs.length === 0 ? (
          <p className="chat-gifs-aviso">Nenhum GIF encontrado.</p>
        ) : (
          gifs.map((g) => (
            <button
              key={g.id}
              type="button"
              className="chat-gif-opcao"
              onClick={() => aoEscolher({ id: g.id, url: g.url, largura: g.largura, altura: g.altura, titulo: g.titulo })}
              title={g.titulo || 'GIF'}
              aria-label={g.titulo || 'GIF'}
              style={{ aspectRatio: `${g.largura} / ${g.altura}` }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={g.previa} alt="" loading="lazy" />
            </button>
          ))
        )}
      </div>
      <div className="chat-gifs-rodape">Powered by GIPHY</div>
    </div>
  );
}
