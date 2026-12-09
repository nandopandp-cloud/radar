'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PainelEmojis } from '@/components/chat/PainelEmojis';

const LARGURA = 336;
const MARGEM = 8;

/**
 * O "+" das reações: qualquer emoji, com busca. Vai para o body, preso ao
 * botão que o abriu — dentro da conversa a rolagem e as janelas cortariam.
 */
export function SeletorReacao({
  ancora, minha, aoEscolher, aoFechar,
}: {
  ancora: HTMLElement;
  minha: string | null;
  aoEscolher: (emoji: string) => void;
  aoFechar: () => void;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const r = ancora.getBoundingClientRect();
    const altura = caixa.current?.offsetHeight ?? 380;
    const left = Math.min(Math.max(r.left + r.width / 2 - LARGURA / 2, MARGEM), window.innerWidth - LARGURA - MARGEM);
    // Acima do botão se couber; senão, embaixo; no limite, encostado na borda.
    let top = r.top - altura - 6;
    if (top < MARGEM) top = Math.min(r.bottom + 6, window.innerHeight - altura - MARGEM);
    setPos({ left, top: Math.max(MARGEM, top) });
  }, [ancora]);

  /* Clique fora, Esc, rolagem da conversa ou tela mudando de tamanho: fecha. */
  useEffect(() => {
    const fora = (e: PointerEvent) => {
      const alvo = e.target as Node;
      if (!caixa.current?.contains(alvo) && !ancora.contains(alvo)) aoFechar();
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); aoFechar(); } };
    const rolou = (e: Event) => { if (!caixa.current?.contains(e.target as Node)) aoFechar(); };
    document.addEventListener('pointerdown', fora, true);
    document.addEventListener('keydown', esc, true);
    window.addEventListener('scroll', rolou, true);
    window.addEventListener('resize', aoFechar);
    return () => {
      document.removeEventListener('pointerdown', fora, true);
      document.removeEventListener('keydown', esc, true);
      window.removeEventListener('scroll', rolou, true);
      window.removeEventListener('resize', aoFechar);
    };
  }, [ancora, aoFechar]);

  return createPortal(
    <div
      ref={caixa}
      className="chat-seletor-reacao"
      style={pos ? { left: pos.left, top: pos.top, width: LARGURA } : { visibility: 'hidden', width: LARGURA }}
      onClick={(e) => e.stopPropagation()}
    >
      <PainelEmojis
        rotulo="Reagir com qualquer emoji"
        focarBusca
        destacado={minha}
        aoEscolher={(e) => { aoEscolher(e); aoFechar(); }}
      />
    </div>,
    document.body,
  );
}
