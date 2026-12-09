'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Avatar } from '@/components/Avatar';
import { REACOES, type ReacaoUI } from '@/lib/chat';
import { nomeDoEmoji } from '@/lib/emojis';

const LARGURA = 232;
const ATRASO_ABRIR_MS = 180;
const ATRASO_FECHAR_MS = 140;

type Aberto = { emoji: string; ancora: HTMLElement; toque: boolean };

/**
 * Os contadores de reação embaixo do balão. Passar o mouse num deles (ou
 * tocar, no celular) mostra quem reagiu — importante nos grupos. No
 * computador, clicar põe ou tira a própria reação; no celular, o toque abre a
 * lista e a ação fica num botão dentro dela.
 */
export function ReacoesMensagem({
  reacoes, meuId, avatarDe, aoReagir,
}: {
  reacoes: ReacaoUI[];
  meuId: string;
  avatarDe: (id: string) => string | null;
  aoReagir: (emoji: string) => void;
}) {
  const [aberto, setAberto] = useState<Aberto | null>(null);
  const relogio = useRef<ReturnType<typeof setTimeout> | null>(null);
  const minha = reacoes.find((r) => r.pessoas.some((p) => p.id === meuId))?.emoji ?? null;

  const agendar = useCallback((fn: () => void, ms: number) => {
    if (relogio.current) clearTimeout(relogio.current);
    relogio.current = setTimeout(fn, ms);
  }, []);
  const cancelar = useCallback(() => {
    if (relogio.current) clearTimeout(relogio.current);
    relogio.current = null;
  }, []);
  useEffect(() => cancelar, [cancelar]);

  const ehToque = () => window.matchMedia('(hover: none)').matches;
  const atual = aberto ? reacoes.find((r) => r.emoji === aberto.emoji) ?? null : null;

  return (
    <div className="chat-reacoes">
      {reacoes.map((r) => {
        const minhaEsta = r.emoji === minha;
        const nome = REACOES.find((x) => x.emoji === r.emoji)?.nome ?? nomeDoEmoji(r.emoji);
        const nomes = r.pessoas.map((p) => (p.id === meuId ? 'você' : p.nome)).join(', ');
        return (
          <button
            key={r.emoji}
            type="button"
            className={`chat-reacao${minhaEsta ? ' minha' : ''}${aberto?.emoji === r.emoji ? ' aberta' : ''}`}
            aria-label={`${nome}, ${r.pessoas.length} ${r.pessoas.length === 1 ? 'pessoa' : 'pessoas'}: ${nomes}`}
            aria-pressed={minhaEsta}
            onMouseEnter={(e) => {
              if (ehToque()) return;
              const ancora = e.currentTarget;
              agendar(() => setAberto({ emoji: r.emoji, ancora, toque: false }), aberto ? 0 : ATRASO_ABRIR_MS);
            }}
            onMouseLeave={() => { if (!aberto?.toque) agendar(() => setAberto(null), ATRASO_FECHAR_MS); }}
            onFocus={(e) => {
              if (e.currentTarget.matches(':focus-visible')) setAberto({ emoji: r.emoji, ancora: e.currentTarget, toque: false });
            }}
            onBlur={() => { if (!aberto?.toque) setAberto(null); }}
            onClick={(e) => {
              e.stopPropagation();
              if (ehToque()) {
                const ancora = e.currentTarget;
                setAberto((a) => (a?.emoji === r.emoji ? null : { emoji: r.emoji, ancora, toque: true }));
                return;
              }
              aoReagir(r.emoji);
            }}
          >
            <span className="chat-reacao-emoji">{r.emoji}</span>
            <span className="chat-reacao-conta">{r.pessoas.length}</span>
          </button>
        );
      })}
      {aberto && atual && (
        <QuemReagiu
          reacao={atual}
          ancora={aberto.ancora}
          toque={aberto.toque}
          meuId={meuId}
          minha={minha === atual.emoji}
          avatarDe={avatarDe}
          aoEntrar={cancelar}
          aoSair={() => { if (!aberto.toque) agendar(() => setAberto(null), ATRASO_FECHAR_MS); }}
          aoFechar={() => setAberto(null)}
          aoReagir={() => { aoReagir(atual.emoji); setAberto(null); }}
        />
      )}
    </div>
  );
}

/** O cartão com quem reagiu, preso ao contador. Vai para o body: a lista de mensagens rola e cortaria. */
function QuemReagiu({
  reacao, ancora, toque, meuId, minha, avatarDe, aoEntrar, aoSair, aoFechar, aoReagir,
}: {
  reacao: ReacaoUI;
  ancora: HTMLElement;
  toque: boolean;
  meuId: string;
  minha: boolean;
  avatarDe: (id: string) => string | null;
  aoEntrar: () => void;
  aoSair: () => void;
  aoFechar: () => void;
  aoReagir: () => void;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; embaixo: boolean } | null>(null);
  const nome = REACOES.find((x) => x.emoji === reacao.emoji)?.nome ?? nomeDoEmoji(reacao.emoji);
  // Eu primeiro, depois na ordem em que reagiram.
  const pessoas = [...reacao.pessoas].sort((a, b) => Number(b.id === meuId) - Number(a.id === meuId));

  useLayoutEffect(() => {
    const r = ancora.getBoundingClientRect();
    const altura = caixa.current?.offsetHeight ?? 160;
    const embaixo = r.top - altura - 8 < 8;
    const left = Math.min(Math.max(r.left + r.width / 2 - LARGURA / 2, 8), window.innerWidth - LARGURA - 8);
    setPos({ left, top: embaixo ? r.bottom + 8 : r.top - altura - 8, embaixo });
  }, [ancora, pessoas.length]);

  /* Rolou a conversa ou tocou fora: fecha. */
  useEffect(() => {
    const fechar = () => aoFechar();
    const fora = (e: PointerEvent) => {
      const alvo = e.target as Node;
      if (!caixa.current?.contains(alvo) && !ancora.contains(alvo)) aoFechar();
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') aoFechar(); };
    window.addEventListener('scroll', fechar, true);
    window.addEventListener('resize', fechar);
    document.addEventListener('pointerdown', fora);
    document.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('scroll', fechar, true);
      window.removeEventListener('resize', fechar);
      document.removeEventListener('pointerdown', fora);
      document.removeEventListener('keydown', esc);
    };
  }, [ancora, aoFechar]);

  return createPortal(
    <div
      ref={caixa}
      className={`chat-quem-reagiu${pos?.embaixo ? ' embaixo' : ''}`}
      style={{ width: LARGURA, left: pos?.left ?? -9999, top: pos?.top ?? -9999, visibility: pos ? 'visible' : 'hidden' }}
      role="dialog"
      aria-label={`Quem reagiu com ${nome}`}
      onMouseEnter={aoEntrar}
      onMouseLeave={aoSair}
    >
      <div className="chat-quem-topo">
        <span className="chat-quem-emoji">{reacao.emoji}</span>
        <span className="chat-quem-titulo">{nome}</span>
        <span className="chat-quem-conta">{reacao.pessoas.length}</span>
      </div>
      <ul className="chat-quem-lista">
        {pessoas.map((p) => (
          <li key={p.id}>
            <Avatar nome={p.nome} avatar={avatarDe(p.id)} tamanho="sm" />
            <span className="chat-quem-nome">{p.nome}</span>
            {p.id === meuId && <span className="chat-quem-voce">você</span>}
          </li>
        ))}
      </ul>
      {toque ? (
        <button type="button" className="chat-quem-acao" onClick={aoReagir}>
          {minha ? 'Tirar a minha reação' : `Reagir com ${reacao.emoji}`}
        </button>
      ) : (
        <div className="chat-quem-dica">{minha ? 'Clique para tirar a sua' : 'Clique para reagir também'}</div>
      )}
    </div>,
    document.body,
  );
}
