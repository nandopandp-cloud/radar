'use client';

import { useEffect } from 'react';
import { IconeAmpliar, IconeBaixo, IconeCima, IconeReduzir, IconeX } from '@/components/icones';
import { useChat } from '@/components/chat/ProvedorChat';
import { Conversa } from '@/components/chat/TelaChat';
import { tituloDaConversa } from '@/lib/chat';
import type { Notificar } from '@/lib/tipos';

const LARGURA_JANELA = 340;
const ESPACO = 12;
const MARGEM = 20;
/** Largura da bandeja compacta e do botão redondo (iguais ao CSS). */
const LARGURA_BANDEJA = 390;
const LARGURA_BANDEJA_AMPLA = 900;
const LARGURA_BOTAO = 56;
const LARGURA_MAXIMIZADA = 1040;

/**
 * Cada conversa aberta numa janela própria, encaixada embaixo, à esquerda da
 * bandeja — várias ao mesmo tempo, cada uma com a sua pessoa ou grupo. Só no
 * computador; no celular a conversa abre na bandeja em tela cheia.
 */
export function JanelasChat({ notificar, bandejaAberta }: { notificar: Notificar; bandejaAberta: boolean }) {
  const chat = useChat();

  /* Quantas cabem: a largura da tela menos a bandeja (ou o botão redondo). */
  const ampla = Boolean(chat?.ampla);
  const setLimite = chat?.setLimiteJanelas;
  useEffect(() => {
    if (!setLimite) return;
    const calcular = () => {
      const ocupado = bandejaAberta
        ? Math.min(ampla ? LARGURA_BANDEJA_AMPLA : LARGURA_BANDEJA, window.innerWidth - 2 * MARGEM)
        : LARGURA_BOTAO;
      const livre = window.innerWidth - MARGEM - ocupado - ESPACO - MARGEM;
      setLimite(Math.max(0, Math.floor((livre + ESPACO) / (LARGURA_JANELA + ESPACO))));
    };
    calcular();
    window.addEventListener('resize', calcular);
    return () => window.removeEventListener('resize', calcular);
  }, [bandejaAberta, ampla, setLimite]);

  if (!chat?.ativo || !chat.computador || !chat.conversas) return null;
  const inicio = MARGEM + (bandejaAberta
    ? Math.min(ampla ? LARGURA_BANDEJA_AMPLA : LARGURA_BANDEJA, window.innerWidth - 2 * MARGEM)
    : LARGURA_BOTAO) + ESPACO;

  const visiveis = chat.janelas.slice(0, chat.limiteJanelas);
  return (
    <>
      {visiveis.map((j, i) => {
        const conversa = chat.conversas!.find((c) => c.id === j.id);
        if (!conversa) return null;
        const alternar = () => chat.minimizarJanela(j.id, !j.minimizada);
        const controles = (
          <span className="chat-controles chat-janela-controles">
            {j.minimizada && conversa.naoLidas > 0 && (
              <span className="chat-janela-conta" aria-label={`${conversa.naoLidas} não lidas`}>
                {conversa.naoLidas > 99 ? '99+' : conversa.naoLidas}
              </span>
            )}
            <button
              className="btn-icone"
              onClick={(e) => { e.stopPropagation(); alternar(); }}
              aria-label={j.minimizada ? 'Abrir a janela' : 'Minimizar a janela'}
              title={j.minimizada ? 'Abrir' : 'Minimizar'}
            >
              {j.minimizada ? <IconeCima size={17} /> : <IconeBaixo size={17} />}
            </button>
            <button
              className="btn-icone"
              onClick={(e) => { e.stopPropagation(); chat.maximizarJanela(j.id, !j.maximizada); }}
              aria-label={j.maximizada ? 'Voltar ao tamanho normal' : 'Maximizar a janela'}
              title={j.maximizada ? 'Tamanho normal' : 'Maximizar'}
            >
              {j.maximizada ? <IconeReduzir size={15} /> : <IconeAmpliar size={15} />}
            </button>
            <button
              className="btn-icone"
              onClick={(e) => { e.stopPropagation(); chat.fecharJanela(j.id); }}
              aria-label="Fechar a janela"
              title="Fechar"
            >
              <IconeX size={16} />
            </button>
          </span>
        );
        return (
          <div
            key={j.id}
            className={`chat-janela${j.minimizada ? ' minimizada' : ''}${j.maximizada ? ' maximizada' : ''}${j.minimizada && conversa.naoLidas > 0 ? ' com-novas' : ''}`}
            style={j.maximizada
              // Maximizada: quase a tela toda, por cima da bandeja e das outras janelas.
              ? { right: MARGEM, width: Math.min(LARGURA_MAXIMIZADA, window.innerWidth - 2 * MARGEM) }
              : { right: inicio + i * (LARGURA_JANELA + ESPACO), width: LARGURA_JANELA }}
            role="dialog"
            aria-label={`Conversa: ${tituloDaConversa(conversa, chat.meuId)}`}
            onClick={(e) => {
              // Clicar no cabeçalho (fora dos botões) minimiza ou abre, como nas janelas de chat de costume.
              const alvo = e.target as HTMLElement;
              if (alvo.closest('.chat-conversa-topo') && !alvo.closest('button, a, input')) alternar();
            }}
          >
            <Conversa conversa={conversa} notificar={notificar} controles={controles} visivel={!j.minimizada} />
          </div>
        );
      })}
    </>
  );
}
