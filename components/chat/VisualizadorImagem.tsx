'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IconeBaixar, IconeDireita, IconeEsquerda, IconeX } from '@/components/icones';
import { urlDoArquivo } from '@/components/chat/AnexosChat';
import type { MensagemUI } from '@/lib/chat';

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 6;
const PASSO = 1.25;

type Vista = { zoom: number; giro: number; x: number; y: number };
const INICIAL: Vista = { zoom: 1, giro: 0, x: 0, y: 0 };

/**
 * Abre as imagens do chat por cima do Radar, sem sair da tela: zoom (botões,
 * roda do mouse, duplo clique, pinça no celular), arrastar quando ampliada,
 * girar, baixar e passar para as outras imagens da conversa.
 */
export function VisualizadorImagem({
  imagens, inicial, aoFechar,
}: {
  imagens: MensagemUI[];
  inicial: string;
  aoFechar: () => void;
}) {
  const [indice, setIndice] = useState(() => Math.max(0, imagens.findIndex((m) => m.id === inicial)));
  const [vista, setVista] = useState<Vista>(INICIAL);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [palco, setPalco] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [arrastando, setArrastando] = useState(false);
  const [saindo, setSaindo] = useState(false);
  const refPalco = useRef<HTMLDivElement>(null);
  const fechar = useRef<HTMLButtonElement>(null);
  const toques = useRef(new Map<number, { x: number; y: number }>());
  const gesto = useRef<{ x: number; y: number; vx: number; vy: number; dist?: number; zoom?: number; naImagem?: boolean } | null>(null);

  const m = imagens[indice] ?? imagens[0];
  const total = imagens.length;

  const sair = useCallback(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { aoFechar(); return; }
    setSaindo(true);
    setTimeout(aoFechar, 180);
  }, [aoFechar]);

  const ir = useCallback((passo: number) => {
    if (total < 2) return;
    setIndice((i) => (i + passo + total) % total);
    setVista(INICIAL);
    setNatural(null);
  }, [total]);

  const ampliar = useCallback((fator: number) => {
    setVista((v) => {
      const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.zoom * fator));
      // Voltando ao tamanho de caber, a imagem também volta ao centro.
      return zoom <= 1 ? { ...v, zoom, x: 0, y: 0 } : { ...v, zoom, x: v.x * (zoom / v.zoom), y: v.y * (zoom / v.zoom) };
    });
  }, []);
  const girar = (lado: 1 | -1) => setVista((v) => ({ ...v, giro: v.giro + 90 * lado, x: 0, y: 0 }));

  /* O tamanho do palco, para a imagem caber (girada ou não). */
  useLayoutEffect(() => {
    const el = refPalco.current;
    if (!el) return;
    const medir = () => setPalco({ w: el.clientWidth, h: el.clientHeight });
    medir();
    const obs = new ResizeObserver(medir);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  /* Teclado, rolagem da página travada e foco no botão de fechar. */
  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null;
    fechar.current?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); sair(); }
      else if (e.key === 'ArrowRight') ir(1);
      else if (e.key === 'ArrowLeft') ir(-1);
      else if (e.key === '+' || e.key === '=') ampliar(PASSO);
      else if (e.key === '-') ampliar(1 / PASSO);
      else if (e.key === '0') setVista((v) => ({ ...INICIAL, giro: v.giro }));
      else if (e.key.toLowerCase() === 'r') girar(e.shiftKey ? -1 : 1);
    };
    document.addEventListener('keydown', tecla);
    const rolagem = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', tecla);
      document.body.style.overflow = rolagem;
      antes?.focus?.();
    };
  }, [ir, ampliar, sair]);

  /* Roda do mouse: zoom em direção ao cursor. */
  useEffect(() => {
    const el = refPalco.current;
    if (!el) return;
    const roda = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const cx = e.clientX - r.left - r.width / 2;
      const cy = e.clientY - r.top - r.height / 2;
      const fator = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022));
      setVista((v) => {
        const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.zoom * fator));
        if (zoom <= 1) return { ...v, zoom, x: 0, y: 0 };
        const k = zoom / v.zoom;
        return { ...v, zoom, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k };
      });
    };
    el.addEventListener('wheel', roda, { passive: false });
    return () => el.removeEventListener('wheel', roda);
  }, []);

  /* Arrastar (ampliada) e pinça com dois dedos. */
  function aoApertar(e: React.PointerEvent) {
    if ((e.target as HTMLElement).closest('button, a')) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    toques.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...toques.current.values()];
    if (pts.length === 2) {
      gesto.current = { x: 0, y: 0, vx: vista.x, vy: vista.y, dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), zoom: vista.zoom };
    } else {
      // Com o ponteiro capturado, o alvo do soltar é o palco: guarda aqui se começou na imagem.
      gesto.current = { x: e.clientX, y: e.clientY, vx: vista.x, vy: vista.y, naImagem: (e.target as HTMLElement).tagName === 'IMG' };
    }
    setArrastando(true);
  }
  function aoMover(e: React.PointerEvent) {
    if (!toques.current.has(e.pointerId) || !gesto.current) return;
    toques.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...toques.current.values()];
    const g = gesto.current;
    if (pts.length === 2 && g.dist && g.zoom) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, g.zoom * (dist / g.dist)));
      setVista((v) => ({ ...v, zoom, ...(zoom <= 1 ? { x: 0, y: 0 } : {}) }));
    } else if (pts.length === 1 && vista.zoom > 1) {
      setVista((v) => ({ ...v, x: g.vx + e.clientX - g.x, y: g.vy + e.clientY - g.y }));
    }
  }
  function aoSoltar(e: React.PointerEvent) {
    const g = gesto.current;
    toques.current.delete(e.pointerId);
    if (toques.current.size === 0) {
      setArrastando(false);
      gesto.current = null;
      // Toque rápido fora da imagem, sem arrastar: fecha.
      const parado = g && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 6 && !g.dist;
      if (parado && !g.naImagem) sair();
    } else {
      const [resto] = [...toques.current.values()];
      gesto.current = { x: resto.x, y: resto.y, vx: vista.x, vy: vista.y };
    }
  }

  if (!m?.arquivo) return null;

  // Cabe no palco (com folga) já considerando o giro; nunca amplia além do tamanho real.
  const deLado = Math.abs(vista.giro / 90) % 2 === 1;
  const w = natural ? (deLado ? natural.h : natural.w) : 1;
  const h = natural ? (deLado ? natural.w : natural.h) : 1;
  const caber = natural && palco.w ? Math.min(1, (palco.w - 32) / w, (palco.h - 32) / h) : 1;
  const escala = caber * vista.zoom;
  const quando = new Date(m.criadaEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  return createPortal(
    <div
      className={`visualizador${saindo ? ' saindo' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={`Imagem: ${m.arquivo.nome}`}
    >
      <header className="visualizador-topo">
        <div className="visualizador-info">
          <span className="visualizador-nome" title={m.arquivo.nome}>{m.arquivo.nome}</span>
          <span className="visualizador-quem">
            {m.autorNome ?? 'Ex-membro'} · {quando}{total > 1 ? ` · ${indice + 1} de ${total}` : ''}
          </span>
        </div>
        <div className="visualizador-acoes">
          <button className="visualizador-botao" onClick={() => ampliar(1 / PASSO)} aria-label="Diminuir zoom" title="Diminuir (−)">
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><circle cx="11" cy="11" r="6.5" /><path d="M8.5 11h5M16 16l4 4" /></svg>
          </button>
          <button className="visualizador-zoom" onClick={() => setVista((v) => ({ ...INICIAL, giro: v.giro }))} title="Voltar ao tamanho de caber (0)">
            {Math.round(vista.zoom * 100)}%
          </button>
          <button className="visualizador-botao" onClick={() => ampliar(PASSO)} aria-label="Aumentar zoom" title="Aumentar (+)">
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><circle cx="11" cy="11" r="6.5" /><path d="M8.5 11h5M11 8.5v5M16 16l4 4" /></svg>
          </button>
          <span className="visualizador-divisa" aria-hidden />
          <button className="visualizador-botao" onClick={() => girar(-1)} aria-label="Girar para a esquerda" title="Girar para a esquerda (Shift+R)">
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4v5h5" /><path d="M4.6 14a8 8 0 1 0 1.9-7.9L4 9" /></svg>
          </button>
          <button className="visualizador-botao" onClick={() => girar(1)} aria-label="Girar para a direita" title="Girar para a direita (R)">
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M20 4v5h-5" /><path d="M19.4 14a8 8 0 1 1-1.9-7.9L20 9" /></svg>
          </button>
          <span className="visualizador-divisa" aria-hidden />
          <a className="visualizador-botao" href={urlDoArquivo(m, true)} download={m.arquivo.nome} aria-label="Baixar imagem" title="Baixar">
            <IconeBaixar size={19} />
          </a>
          <button ref={fechar} className="visualizador-botao" onClick={sair} aria-label="Fechar" title="Fechar (Esc)">
            <IconeX size={20} />
          </button>
        </div>
      </header>

      <div
        ref={refPalco}
        className={`visualizador-palco${vista.zoom > 1 ? ' ampliada' : ''}${arrastando ? ' arrastando' : ''}`}
        onPointerDown={aoApertar}
        onPointerMove={aoMover}
        onPointerUp={aoSoltar}
        onPointerCancel={aoSoltar}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).tagName !== 'IMG') return;
          if (vista.zoom > 1) { setVista((v) => ({ ...INICIAL, giro: v.giro })); return; }
          const r = refPalco.current!.getBoundingClientRect();
          const cx = e.clientX - r.left - r.width / 2;
          const cy = e.clientY - r.top - r.height / 2;
          setVista((v) => ({ ...v, zoom: 2.5, x: -cx * 1.5, y: -cy * 1.5 }));
        }}
      >
        {!natural && <span className="visualizador-carregando" aria-label="Carregando" />}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={m.id}
          ref={(el) => {
            // Já veio do cache antes de o onLoad ser ligado: mede na hora.
            if (el?.complete && el.naturalWidth && !natural) setNatural({ w: el.naturalWidth, h: el.naturalHeight });
          }}
          src={urlDoArquivo(m)}
          alt={m.arquivo.nome}
          draggable={false}
          onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          style={{
            width: natural?.w, height: natural?.h, opacity: natural ? 1 : 0,
            transform: `translate(-50%, -50%) translate(${vista.x}px, ${vista.y}px) rotate(${vista.giro}deg) scale(${escala})`,
          }}
        />
        {total > 1 && (
          <>
            <button className="visualizador-seta esquerda" onClick={() => ir(-1)} aria-label="Imagem anterior" title="Anterior (←)">
              <IconeEsquerda size={22} />
            </button>
            <button className="visualizador-seta direita" onClick={() => ir(1)} aria-label="Próxima imagem" title="Próxima (→)">
              <IconeDireita size={22} />
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
