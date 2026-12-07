'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Sinaliza mensagens não lidas na própria aba do navegador:
 * - o ícone da aba ganha um contador vermelho enquanto houver não lidas;
 * - chegou mensagem com a pessoa fora do Radar (outra aba ou outro programa),
 *   o ícone e o título piscam até ela voltar.
 */

const PREFIXO = /^\((\d+|99\+)\)\s*/;

/** Fora: aba escondida ou janela sem foco (o foco dentro de um iframe do Radar não conta). */
function estaFora(): boolean {
  if (document.visibilityState !== 'visible') return true;
  if (document.hasFocus()) return false;
  return document.activeElement?.tagName !== 'IFRAME';
}

/**
 * Relógio para piscar. Num Worker, porque o Chrome reduz os timers de abas
 * escondidas há mais de 5 minutos a um por minuto — e é justamente aí que o
 * aviso precisa piscar.
 */
function relogio(ms: number, aoBater: () => void): () => void {
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms});`], { type: 'text/javascript' }));
    const w = new Worker(url);
    w.onmessage = aoBater;
    return () => { w.terminate(); URL.revokeObjectURL(url); };
  } catch {
    const t = setInterval(aoBater, ms);
    return () => clearInterval(t);
  }
}

function trocarIcone(href: string) {
  const links = document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]');
  if (links.length === 0) {
    const l = document.createElement('link');
    l.rel = 'icon';
    l.href = href;
    document.head.appendChild(l);
    return;
  }
  links.forEach((l) => { if (l.href !== href) l.href = href; });
}

/** O ícone do Radar com o contador vermelho no canto (PNG em data URL). */
function desenharIcone(img: HTMLImageElement, conta: number): string | null {
  const lado = 64;
  const tela = document.createElement('canvas');
  tela.width = lado;
  tela.height = lado;
  const ctx = tela.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, lado, lado);

  const texto = conta > 99 ? '99+' : String(conta);
  const altura = 44;
  const largura = texto.length === 1 ? altura : texto.length === 2 ? 56 : 64;
  const x = lado - largura;
  const r = altura / 2;
  ctx.beginPath();
  ctx.moveTo(x + r, 0);
  ctx.lineTo(x + largura - r, 0);
  ctx.arc(x + largura - r, r, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x + r, altura);
  ctx.arc(x + r, r, r, Math.PI / 2, (3 * Math.PI) / 2);
  ctx.closePath();
  ctx.fillStyle = '#ef4444';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${texto.length >= 3 ? 24 : texto.length === 2 ? 30 : 34}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(texto, x + largura / 2, r + 1);
  try { return tela.toDataURL('image/png'); } catch { return null; }
}

export function useAvisoNaAba(ativo: boolean, naoLidas: number) {
  const [fora, setFora] = useState(false);
  /** O texto que pisca no título: quem mandou a última mensagem enquanto a pessoa estava fora. */
  const [chamada, setChamada] = useState<string | null>(null);
  const [imagem, setImagem] = useState<HTMLImageElement | null>(null);
  const tituloBase = useRef('');
  const iconeOriginal = useRef('/icon.png');
  const cache = useRef(new Map<number, string>());

  /* Guarda o título e o ícone originais e acompanha se a pessoa saiu da aba. */
  useEffect(() => {
    if (!ativo) return;
    tituloBase.current = document.title.replace(PREFIXO, '');
    const link = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
    if (link?.href) iconeOriginal.current = link.href;
    const img = new Image();
    img.onload = () => setImagem(img);
    img.src = iconeOriginal.current;

    const atualizar = () => {
      const f = estaFora();
      setFora(f);
      if (!f) setChamada(null);
    };
    atualizar();
    document.addEventListener('visibilitychange', atualizar);
    window.addEventListener('focus', atualizar);
    window.addEventListener('blur', atualizar);
    return () => {
      document.removeEventListener('visibilitychange', atualizar);
      window.removeEventListener('focus', atualizar);
      window.removeEventListener('blur', atualizar);
      document.title = tituloBase.current;
      trocarIcone(iconeOriginal.current);
    };
  }, [ativo]);

  /* Contador no ícone e no título; pisca quando chegou mensagem com a pessoa fora. */
  useEffect(() => {
    if (!ativo || !tituloBase.current) return;
    const titulo = naoLidas > 0 ? `(${naoLidas > 99 ? '99+' : naoLidas}) ${tituloBase.current}` : tituloBase.current;
    let comConta = iconeOriginal.current;
    if (naoLidas > 0 && imagem) {
      const guardado = cache.current.get(naoLidas) ?? desenharIcone(imagem, naoLidas);
      if (guardado) { cache.current.set(naoLidas, guardado); comConta = guardado; }
    }
    const mostrar = (aceso: boolean) => {
      document.title = aceso && chamada ? chamada : titulo;
      trocarIcone(aceso ? iconeOriginal.current : comConta);
    };
    mostrar(false);
    if (!(fora && chamada && naoLidas > 0)) return;
    let aceso = false;
    const parar = relogio(1000, () => { aceso = !aceso; mostrar(aceso); });
    return () => { parar(); mostrar(false); };
  }, [ativo, naoLidas, fora, chamada, imagem]);

  /** Avisa que chegou mensagem: só pisca se a pessoa estiver fora do Radar. */
  const chamar = useCallback((texto: string) => {
    if (estaFora()) setChamada(texto);
  }, []);

  return { chamar };
}
