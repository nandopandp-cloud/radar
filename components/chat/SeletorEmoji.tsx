'use client';

import { useEffect, useRef } from 'react';
import { PainelEmojis } from '@/components/chat/PainelEmojis';

/** Os emojis do campo de escrever: abre em cima da caixa, fecha ao clicar fora ou com Esc. */
export function SeletorEmoji({ aoEscolher, aoFechar, aoIrParaBusca }: {
  aoEscolher: (emoji: string) => void;
  aoFechar: () => void;
  aoIrParaBusca?: () => void;
}) {
  const caixa = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fora = (e: PointerEvent) => {
      const alvo = e.target as Element | null;
      if (caixa.current?.contains(alvo) || alvo?.closest?.('.chat-emoji-botao')) return;
      aoFechar();
    };
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); aoFechar(); } };
    document.addEventListener('pointerdown', fora, true);
    document.addEventListener('keydown', tecla, true);
    return () => {
      document.removeEventListener('pointerdown', fora, true);
      document.removeEventListener('keydown', tecla, true);
    };
  }, [aoFechar]);

  return (
    <div className="chat-emojis" ref={caixa}>
      <PainelEmojis aoEscolher={aoEscolher} aoIrParaBusca={aoIrParaBusca} />
    </div>
  );
}
