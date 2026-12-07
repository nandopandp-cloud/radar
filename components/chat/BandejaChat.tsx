'use client';

import { useEffect, useState } from 'react';
import { IconeAmpliar, IconeBalao, IconeBaixo, IconeReduzir } from '@/components/icones';
import { useChat } from '@/components/chat/ProvedorChat';
import { TelaChat } from '@/components/chat/TelaChat';
import type { Notificar } from '@/lib/tipos';

const CHAVE_AMPLA = 'radar:chat-ampla';

/**
 * As conversas numa bandeja que flutua sobre qualquer tela do Radar: um botão
 * no canto inferior direito abre e minimiza. Compacta, mostra a lista ou a
 * conversa; ampliada, as duas lado a lado. No celular ocupa a tela toda.
 */
export function BandejaChat({ notificar }: { notificar: Notificar }) {
  const chat = useChat();
  const [ampla, setAmpla] = useState(false);
  const ativo = Boolean(chat?.ativo);
  const setBandeja = chat?.setBandeja;

  useEffect(() => {
    try { setAmpla(localStorage.getItem(CHAVE_AMPLA) === '1'); } catch { /* sem armazenamento */ }
  }, []);

  /* Links antigos para ?aba=chat abrem a bandeja. */
  useEffect(() => {
    if (ativo && new URLSearchParams(window.location.search).get('aba') === 'chat') setBandeja?.(true);
  }, [ativo, setBandeja]);

  /* O botão flutuante ocupa o canto: outras caixas fixas sobem um pouco. */
  useEffect(() => {
    document.body.classList.toggle('com-chat-flutuante', ativo);
    return () => document.body.classList.remove('com-chat-flutuante');
  }, [ativo]);

  if (!chat?.ativo) return null;
  const { bandeja, naoLidas } = chat;

  function alternarAmpla() {
    setAmpla((a) => {
      try { localStorage.setItem(CHAVE_AMPLA, a ? '0' : '1'); } catch { /* sem armazenamento */ }
      return !a;
    });
  }

  if (!bandeja) {
    return (
      <button
        className="chat-lancador"
        onClick={() => chat.setBandeja(true)}
        aria-label={naoLidas > 0 ? `Conversas: ${naoLidas} não lidas` : 'Abrir conversas'}
        title="Conversas"
      >
        <IconeBalao size={24} />
        {naoLidas > 0 && <span className="chat-lancador-conta">{naoLidas > 99 ? '99+' : naoLidas}</span>}
      </button>
    );
  }

  const controles = (
    <span className="chat-controles">
      <button
        className="btn-icone chat-ampliar"
        onClick={alternarAmpla}
        aria-label={ampla ? 'Reduzir a bandeja' : 'Ampliar a bandeja'}
        title={ampla ? 'Reduzir' : 'Ampliar'}
      >
        {ampla ? <IconeReduzir size={16} /> : <IconeAmpliar size={16} />}
      </button>
      <button
        className="btn-icone"
        onClick={() => chat.setBandeja(false)}
        aria-label="Minimizar conversas"
        title="Minimizar"
      >
        <IconeBaixo size={18} />
      </button>
    </span>
  );

  return (
    <div className={`chat-bandeja${ampla ? ' ampla' : ''}`} role="dialog" aria-label="Conversas">
      <TelaChat notificar={notificar} controles={controles} />
    </div>
  );
}
