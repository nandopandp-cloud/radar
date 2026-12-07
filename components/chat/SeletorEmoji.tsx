'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Emojis mais usados numa equipe de trabalho, sem biblioteca externa: o
 * emoji é texto comum, então vai na mensagem como qualquer letra.
 */
const GRUPOS: { nome: string; emojis: string[] }[] = [
  {
    nome: 'Rostos',
    emojis: [
      '😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣', '😊', '🙂', '😉', '😍', '🥰', '😘', '😎', '🤩',
      '🥳', '🤗', '🤔', '🤨', '😐', '😑', '🙄', '😏', '😬', '😮', '😯', '😲', '😳', '🥺', '😢', '😭',
      '😤', '😠', '😡', '🤯', '😱', '😴', '🤤', '😷', '🤒', '🤧', '😇', '🤠', '🤓', '🧐', '😅', '🫡',
    ],
  },
  {
    nome: 'Gestos',
    emojis: [
      '👍', '👎', '👏', '🙌', '🙏', '🤝', '👋', '✌️', '🤞', '🫶', '👌', '🤙', '💪', '👀', '☝️', '👉',
      '👈', '👆', '👇', '✋', '🤚', '🖐️', '✍️', '🤦', '🤷', '🙋', '🙆', '🙅', '💁', '🧠',
    ],
  },
  {
    nome: 'Trabalho',
    emojis: [
      '📄', '📑', '📊', '📈', '📉', '🗂️', '📁', '📂', '📎', '🖇️', '📌', '📍', '📝', '✏️', '🖊️', '📅',
      '📆', '🗓️', '⏰', '⏳', '⌛', '💻', '🖥️', '📱', '☎️', '📞', '📧', '📨', '📤', '📥', '🧾', '💰',
      '💵', '💳', '🏦', '🧮', '🔍', '🔒', '🔑', '🏢', '☕', '🍕', '🎯', '🚀', '🏆', '🎉', '🎂', '🎁',
    ],
  },
  {
    nome: 'Símbolos',
    emojis: [
      '✅', '☑️', '✔️', '❌', '❎', '⚠️', '❗', '❓', '‼️', '⁉️', '💯', '🔥', '⭐', '🌟', '✨', '💡',
      '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '💔', '🟢', '🟡', '🔴', '🔵', '⚪', '⬆️', '⬇️',
      '➡️', '⬅️', '🔄', '🆗', '🆕', '🆘', '⏸️', '▶️',
    ],
  },
];

const CHAVE_RECENTES = 'radar:chat-emojis-recentes';
const MAXIMO_RECENTES = 16;

function lerRecentes(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE_RECENTES) ?? '[]');
    return Array.isArray(v) ? v.filter((e): e is string => typeof e === 'string').slice(0, MAXIMO_RECENTES) : [];
  } catch { return []; }
}

export function SeletorEmoji({ aoEscolher, aoFechar }: { aoEscolher: (emoji: string) => void; aoFechar: () => void }) {
  const caixa = useRef<HTMLDivElement>(null);
  // Só existe no navegador (abre por clique), então já pode ler na criação.
  const [recentes, setRecentes] = useState<string[]>(lerRecentes);

  /* Fecha ao clicar fora ou com Esc. */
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

  function escolher(emoji: string) {
    const nova = [emoji, ...recentes.filter((e) => e !== emoji)].slice(0, MAXIMO_RECENTES);
    setRecentes(nova);
    try { localStorage.setItem(CHAVE_RECENTES, JSON.stringify(nova)); } catch { /* sem armazenamento */ }
    aoEscolher(emoji);
  }

  const grupos = recentes.length > 0 ? [{ nome: 'Recentes', emojis: recentes }, ...GRUPOS] : GRUPOS;

  return (
    <div className="chat-emojis" ref={caixa} role="dialog" aria-label="Emojis">
      {grupos.map((g) => (
        <section key={g.nome}>
          <div className="chat-emojis-grupo">{g.nome}</div>
          <div className="chat-emojis-grade">
            {[...new Set(g.emojis)].map((e) => (
              <button key={e} type="button" className="chat-emoji" onClick={() => escolher(e)} aria-label={e}>
                {e}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
