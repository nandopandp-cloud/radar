'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CORES_PASTA, EMOJIS_PASTA, validarEmoji, type PastaUI } from '@/lib/documentos';

/** Largura do balão; a posição é ajustada para ele nunca sair da tela. */
const LARGURA = 268;

/**
 * Atalho para trocar a cor e o emoji de uma pasta sem abrir o painel de
 * detalhes. Abre ao lado do botão de paleta da árvore (ou onde a pessoa
 * clicou com o botão direito). Cada clique já aplica; o balão fica aberto
 * para a pessoa experimentar cores, e fecha com Esc ou clique fora.
 */
export function PopoverAparencia({
  pasta,
  ancora,
  aoMudar,
  aoFechar,
}: {
  pasta: PastaUI;
  /** Ponto da tela onde o balão nasce (canto superior esquerdo desejado). */
  ancora: { x: number; y: number };
  aoMudar: (mudanca: { cor?: string | null; emoji?: string | null }) => void;
  aoFechar: () => void;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: ancora.x, top: ancora.y });
  const [proprio, setProprio] = useState('');
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  const corAtual = pasta.cor ?? 'azul';
  const erroProprio = proprio.trim() ? validarEmoji(proprio) : null;

  // Mantém o balão dentro da janela, virando para cima se faltar espaço embaixo.
  useLayoutEffect(() => {
    const altura = caixa.current?.offsetHeight ?? 0;
    const margem = 8;
    let left = Math.min(ancora.x, window.innerWidth - LARGURA - margem);
    let top = ancora.y;
    if (top + altura > window.innerHeight - margem) top = Math.max(margem, ancora.y - altura - 8);
    left = Math.max(margem, left);
    setPos({ left, top });
  }, [ancora.x, ancora.y]);

  useEffect(() => {
    const foraDaCaixa = (e: MouseEvent) => {
      if (caixa.current && !caixa.current.contains(e.target as Node)) fechar.current();
    };
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar.current(); };
    const redimensionar = () => fechar.current();
    // No próximo tique: o mesmo clique que abriu não pode fechar.
    const t = setTimeout(() => document.addEventListener('mousedown', foraDaCaixa));
    window.addEventListener('keydown', tecla);
    window.addEventListener('resize', redimensionar);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', foraDaCaixa);
      window.removeEventListener('keydown', tecla);
      window.removeEventListener('resize', redimensionar);
    };
  }, []);

  return (
    <div
      ref={caixa}
      className="arq-popover"
      style={{ left: pos.left, top: pos.top, width: LARGURA }}
      role="dialog"
      aria-label={`Aparência da pasta ${pasta.nome}`}
    >
      <div className="arq-popover-titulo" title={pasta.nome}>
        {pasta.emoji ? `${pasta.emoji} ` : ''}{pasta.nome}
      </div>

      <div className="arq-cores" role="radiogroup" aria-label="Cor da pasta">
        {CORES_PASTA.map((c) => (
          <button
            key={c.id}
            role="radio"
            aria-checked={corAtual === c.id}
            className={`arq-cor${corAtual === c.id ? ' ativa' : ''}`}
            style={{ background: c.cor }}
            title={c.nome}
            aria-label={c.nome}
            onClick={() => corAtual !== c.id && aoMudar({ cor: c.id })}
          />
        ))}
      </div>

      <div className="arq-popover-sub">
        <span>Emoji</span>
        {pasta.emoji && (
          <button className="arq-popover-remover" onClick={() => aoMudar({ emoji: null })}>
            Remover
          </button>
        )}
      </div>
      <div className="arq-emojis-grade arq-popover-emojis">
        {EMOJIS_PASTA.map((e) => (
          <button
            key={e}
            className={`arq-emoji${pasta.emoji === e ? ' ativo' : ''}`}
            onClick={() => aoMudar({ emoji: pasta.emoji === e ? null : e })}
            aria-label={pasta.emoji === e ? `Remover ${e}` : `Usar ${e}`}
          >
            {e}
          </button>
        ))}
      </div>
      <form
        className="arq-emoji-proprio"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (!proprio.trim() || erroProprio) return;
          aoMudar({ emoji: proprio.trim() });
          setProprio('');
        }}
      >
        <input
          className="entrada"
          placeholder="Ou cole outro emoji"
          value={proprio}
          onChange={(e) => setProprio(e.target.value)}
          aria-label="Outro emoji"
        />
        <button className="btn btn-secundario btn-pequeno" disabled={!proprio.trim() || Boolean(erroProprio)}>
          Usar
        </button>
      </form>
      {erroProprio && <div className="arq-emoji-erro">{erroProprio}</div>}
    </div>
  );
}
