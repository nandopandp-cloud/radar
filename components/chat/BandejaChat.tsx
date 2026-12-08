'use client';

import { useEffect, useState } from 'react';
import { IconeAmpliar, IconeBalao, IconeBaixo, IconeReduzir, IconeSino, IconeSinoMudo } from '@/components/icones';
import { useChat } from '@/components/chat/ProvedorChat';
import { AvisoChamada } from '@/components/chat/AvisoChamada';
import { JanelasChat } from '@/components/chat/JanelasChat';
import { TelaChat } from '@/components/chat/TelaChat';
import type { Notificar } from '@/lib/tipos';

/** Tempo da animação de fechar (igual ao CSS de .chat-bandeja.saindo). */
const FECHAR_MS = 240;

/**
 * As conversas numa bandeja que flutua sobre qualquer tela do Radar: um botão
 * no canto inferior direito abre e minimiza. Compacta, mostra a lista ou a
 * conversa; ampliada, as duas lado a lado. No celular ocupa a tela toda.
 */
export function BandejaChat({ notificar }: { notificar: Notificar }) {
  const chat = useChat();
  const ativo = Boolean(chat?.ativo);
  const setBandeja = chat?.setBandeja;

  /* Links antigos para ?aba=chat abrem a bandeja. */
  useEffect(() => {
    if (ativo && new URLSearchParams(window.location.search).get('aba') === 'chat') setBandeja?.(true);
  }, [ativo, setBandeja]);

  /* O botão flutuante ocupa o canto: outras caixas fixas sobem um pouco. */
  useEffect(() => {
    document.body.classList.toggle('com-chat-flutuante', ativo);
    return () => document.body.classList.remove('com-chat-flutuante');
  }, [ativo]);

  /* Com a bandeja (ou alguma janela de conversa) aberta, os avisos sobem para não cobrir a conversa. */
  const aberta = Boolean(chat?.ativo && (chat.bandeja || (chat.computador && chat.janelas.length > 0)));
  useEffect(() => {
    document.body.classList.toggle('com-chat-aberto', aberta);
    return () => document.body.classList.remove('com-chat-aberto');
  }, [aberta]);

  /*
   * Fechar anima: a bandeja continua na tela por um instante com a classe
   * "saindo" (encolhe de volta para o botão) e só então sai do DOM.
   */
  const pedida = Boolean(chat?.bandeja);
  const [montada, setMontada] = useState(pedida);
  const [saindo, setSaindo] = useState(false);
  useEffect(() => {
    if (pedida) { setMontada(true); setSaindo(false); return; }
    setSaindo(true);
    const calma = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = setTimeout(() => { setMontada(false); setSaindo(false); }, calma ? 0 : FECHAR_MS);
    return () => clearTimeout(t);
  }, [pedida]);

  if (!chat?.ativo) return null;
  const { bandeja, naoLidas } = chat;

  const ampla = chat.ampla;
  function alternarAmpla() {
    chat!.setAmpla(!ampla);
  }
  const janelas = <><JanelasChat notificar={notificar} bandejaAberta={bandeja} /><AvisoChamada /></>;

  const lancador = !bandeja && (
    <button
      className={`chat-lancador${naoLidas > 0 ? ' com-novas' : ''}`}
      onClick={() => chat.setBandeja(true)}
      aria-label={naoLidas > 0 ? `Conversas: ${naoLidas} não lidas` : 'Abrir conversas'}
      title="Conversas"
    >
      <IconeBalao size={24} />
      {naoLidas > 0 && <span className="chat-lancador-conta">{naoLidas > 99 ? '99+' : naoLidas}</span>}
    </button>
  );
  if (!montada) return <>{lancador}{janelas}</>;

  const controles = (
    <span className="chat-controles">
      <button
        className="btn-icone"
        onClick={() => chat.setSom(!chat.som)}
        aria-label={chat.som ? 'Desligar o som de mensagem nova' : 'Ligar o som de mensagem nova'}
        aria-pressed={chat.som}
        title={chat.som ? 'Som ligado' : 'Som desligado'}
      >
        {chat.som ? <IconeSino size={17} /> : <IconeSinoMudo size={17} />}
      </button>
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
    <>
      {lancador}
      {janelas}
      <div className={`chat-bandeja${ampla ? ' ampla' : ''}${saindo ? ' saindo' : ''}`} role="dialog" aria-label="Conversas">
        <TelaChat notificar={notificar} controles={controles} />
      </div>
    </>
  );
}
