'use client';

import { useEffect, useRef, useState } from 'react';
import { IconeAmpliar, IconeBaixo, IconeCima, IconeEncaixar, IconeReduzir, IconeX } from '@/components/icones';
import { useChat, type JanelaChat } from '@/components/chat/ProvedorChat';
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
const ALTURA_JANELA = 520;
const ALTURA_MINIMIZADA = 56;
/** Distância mínima da borda da tela para uma janela solta. */
const MARGEM_TELA = 8;
/** Abaixo disso é clique (minimiza/abre), não arrasto. */
const LIMIAR_ARRASTO = 5;
/** Encaixadas ficam sob a bandeja; soltas, por cima dela (a pessoa as pôs ali). */
const Z_ENCAIXADA = 47;
const Z_SOLTA = 50;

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

  /* Arrasto em andamento: a posição muda na tela a cada movimento e só é gravada ao soltar. */
  const [arrasto, setArrasto] = useState<{ id: string; x: number; y: number; moveu: boolean } | null>(null);
  const inicioArrasto = useRef<{ id: string; px: number; py: number; x: number; y: number; minimizada: boolean } | null>(null);
  /* A tela mudou de tamanho: as soltas são reposicionadas para continuar à vista. */
  const [, setTamanhoTela] = useState(0);
  useEffect(() => {
    const ao = () => setTamanhoTela(window.innerWidth * 10000 + window.innerHeight);
    window.addEventListener('resize', ao);
    return () => window.removeEventListener('resize', ao);
  }, []);

  if (!chat?.ativo || !chat.computador || !chat.conversas) return null;
  const inicio = MARGEM + (bandejaAberta
    ? Math.min(ampla ? LARGURA_BANDEJA_AMPLA : LARGURA_BANDEJA, window.innerWidth - 2 * MARGEM)
    : LARGURA_BOTAO) + ESPACO;
  const alturaJanela = Math.min(ALTURA_JANELA, window.innerHeight - 2 * MARGEM);

  /** Mantém a janela inteira dentro da tela (minimizada, basta o cabeçalho). */
  const dentroDaTela = (x: number, y: number, minimizada: boolean) => ({
    x: Math.min(Math.max(MARGEM_TELA, x), window.innerWidth - LARGURA_JANELA - MARGEM_TELA),
    y: Math.min(Math.max(MARGEM_TELA, y), window.innerHeight - (minimizada ? ALTURA_MINIMIZADA : alturaJanela) - MARGEM_TELA),
  });

  const encaixadas = chat.janelas.filter((j) => !j.solta).slice(0, chat.limiteJanelas);
  const soltas = chat.janelas.filter((j) => j.solta).sort((a, b) => (a.frente ?? 0) - (b.frente ?? 0));

  function apertar(e: React.PointerEvent<HTMLDivElement>, j: JanelaChat) {
    const alvo = e.target as HTMLElement;
    if (e.button !== 0 || j.maximizada) return;
    chat!.trazerJanela(j.id);
    if (!alvo.closest('.chat-conversa-topo') || alvo.closest('button, a, input, [role="menu"]')) return;
    const caixa = e.currentTarget.getBoundingClientRect();
    inicioArrasto.current = { id: j.id, px: e.clientX, py: e.clientY, x: caixa.left, y: caixa.top, minimizada: j.minimizada };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function mover(e: React.PointerEvent<HTMLDivElement>) {
    const a = inicioArrasto.current;
    if (!a) return;
    const dx = e.clientX - a.px;
    const dy = e.clientY - a.py;
    if (!arrasto?.moveu && Math.hypot(dx, dy) < LIMIAR_ARRASTO) return;
    const p = dentroDaTela(a.x + dx, a.y + dy, a.minimizada);
    setArrasto({ id: a.id, ...p, moveu: true });
  }
  function soltar(j: JanelaChat) {
    const a = inicioArrasto.current;
    inicioArrasto.current = null;
    if (!a) return;
    if (arrasto?.moveu) chat!.moverJanela(j.id, { x: arrasto.x, y: arrasto.y });
    // Clique sem arrastar no cabeçalho: minimiza ou abre, como nas janelas de chat de costume.
    else chat!.minimizarJanela(j.id, !j.minimizada);
    setArrasto(null);
  }

  const desenhar = (j: JanelaChat, posicao: React.CSSProperties, z: number) => {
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
        {j.solta && !j.maximizada && (
          <button
            className="btn-icone"
            onClick={(e) => { e.stopPropagation(); chat.moverJanela(j.id, null); }}
            aria-label="Encaixar de volta embaixo"
            title="Encaixar de volta embaixo"
          >
            <IconeEncaixar size={16} />
          </button>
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
    const sendoArrastada = arrasto?.id === j.id && arrasto.moveu;
    return (
      <div
        key={j.id}
        className={`chat-janela${j.minimizada ? ' minimizada' : ''}${j.maximizada ? ' maximizada' : ''}${j.solta ? ' solta' : ''}${sendoArrastada ? ' arrastando' : ''}${j.minimizada && conversa.naoLidas > 0 ? ' com-novas' : ''}`}
        style={j.maximizada
          // Maximizada: quase a tela toda, por cima da bandeja e das outras janelas.
          ? { right: MARGEM, width: Math.min(LARGURA_MAXIMIZADA, window.innerWidth - 2 * MARGEM) }
          : { ...posicao, width: LARGURA_JANELA, zIndex: z }}
        role="dialog"
        aria-label={`Conversa: ${tituloDaConversa(conversa, chat.meuId)}`}
        onPointerDown={(e) => apertar(e, j)}
        onPointerMove={mover}
        onPointerUp={() => soltar(j)}
        onPointerCancel={() => { inicioArrasto.current = null; setArrasto(null); }}
      >
        <Conversa conversa={conversa} notificar={notificar} controles={controles} visivel={!j.minimizada} />
      </div>
    );
  };

  return (
    <>
      {encaixadas.map((j, i) => {
        if (arrasto?.id === j.id && arrasto.moveu) {
          return desenhar(j, { left: arrasto.x, top: arrasto.y, bottom: 'auto' }, Z_SOLTA + soltas.length + 1);
        }
        return desenhar(j, { right: inicio + i * (LARGURA_JANELA + ESPACO) }, Z_ENCAIXADA);
      })}
      {soltas.map((j, i) => {
        const p = arrasto?.id === j.id && arrasto.moveu
          ? { x: arrasto.x, y: arrasto.y }
          : dentroDaTela(j.solta!.x, j.solta!.y, j.minimizada);
        return desenhar(j, { left: p.x, top: p.y, bottom: 'auto' }, Z_SOLTA + i + (arrasto?.id === j.id ? soltas.length : 0));
      })}
    </>
  );
}
