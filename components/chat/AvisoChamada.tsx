'use client';

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Avatar } from '@/components/Avatar';
import { IconeVideo, IconeX } from '@/components/icones';
import { useChat } from '@/components/chat/ProvedorChat';
import { primeiraAbaATocar, tocarToqueDeChamada } from '@/components/chat/somChat';
import { tituloDaConversa } from '@/lib/chat';

/** Quanto tempo o aviso fica tocando antes de sumir (o convite segue na conversa). */
const TOCA_POR_MS = 45_000;
const CANAL = 'radar:chamada';

/**
 * Chamada de vídeo chegando: aviso por cima de tudo, com toque, foto e nome de
 * quem chama. "Atender" abre o Meet direto numa aba nova (quem recebe não
 * precisa autorizar nada — só estar com o Google aberto no navegador).
 */
export function AvisoChamada() {
  const chat = useChat();
  const recebida = chat?.chamadaRecebida ?? null;
  const fechar = chat?.fecharChamada;
  const id = recebida?.mensagem.id;

  /* Toca (numa aba só), some sozinho e fecha nas outras abas quando uma atende ou recusa. */
  useEffect(() => {
    if (!id || !fechar) return;
    const parar = primeiraAbaATocar(`chamada-${id}`) ? tocarToqueDeChamada() : () => {};
    const t = setTimeout(fechar, TOCA_POR_MS);
    let canal: BroadcastChannel | null = null;
    try {
      canal = new BroadcastChannel(CANAL);
      canal.onmessage = (e) => { if (e.data === id) fechar(); };
    } catch { /* navegador sem BroadcastChannel: cada aba fecha a sua */ }
    return () => { parar(); clearTimeout(t); canal?.close(); };
  }, [id, fechar]);

  if (!recebida || !chat?.ativo || !recebida.mensagem.chamada) return null;
  const { mensagem, conversa } = recebida;
  const quem = mensagem.autorNome ?? 'Alguém da equipe';
  const grupo = conversa.tipo === 'GRUPO';
  const avisarOutrasAbas = () => {
    try { const c = new BroadcastChannel(CANAL); c.postMessage(mensagem.id); c.close(); } catch { /* sem canal */ }
  };
  const responder = (atender: boolean) => {
    if (atender) window.open(mensagem.chamada!.url, '_blank', 'noopener');
    avisarOutrasAbas();
    chat.fecharChamada();
  };

  return createPortal(
    <div className="aviso-chamada" role="alertdialog" aria-live="assertive" aria-label={`${quem} está chamando para uma chamada de vídeo`}>
      <div className="aviso-chamada-foto">
        <span className="aviso-chamada-onda" aria-hidden />
        <span className="aviso-chamada-onda atrasada" aria-hidden />
        <Avatar nome={quem} avatar={mensagem.autorId ? chat.avatarDe(mensagem.autorId) : null} tamanho="lg" />
      </div>
      <div className="aviso-chamada-texto">
        <span className="aviso-chamada-quem">{quem}</span>
        <span className="aviso-chamada-sub">
          <IconeVideo size={14} />
          <span>{grupo ? `Chamada no grupo ${tituloDaConversa(conversa, chat.meuId)}` : 'Chamada de vídeo · Google Meet'}</span>
        </span>
      </div>
      <div className="aviso-chamada-botoes">
        <button className="aviso-chamada-recusar" onClick={() => responder(false)} aria-label="Recusar" title="Recusar">
          <IconeX size={20} />
        </button>
        <button className="aviso-chamada-atender" onClick={() => responder(true)} aria-label="Atender" title="Atender (abre o Google Meet)">
          <IconeVideo size={20} /> <span>Atender</span>
        </button>
      </div>
    </div>,
    document.body,
  );
}
