'use client';

import { Fragment } from 'react';
import { MARCA_COR } from '@/lib/formato';

/**
 * Mostra o texto de uma mensagem com a formatação aplicada (ver lib/formato.ts).
 * Monta elementos React — nunca HTML cru —, então nada do que a pessoa digita
 * vira código na tela. Links só http(s), abrindo em outra aba.
 */

const INLINE = new RegExp([
  '`([^`\\n]+)`', //                                              1 código
  '\\[([^\\]\\n]+)\\]\\((https?:\\/\\/[^\\s)]+)\\)', //           2 texto, 3 link
  '(?<![\\p{L}\\p{N}*])\\*(?=\\S)([^*\\n]*?\\S)\\*(?![\\p{L}\\p{N}*])', // 4 negrito
  '(?<![\\p{L}\\p{N}_])_(?=\\S)([^_\\n]*?\\S)_(?![\\p{L}\\p{N}_])', //   5 itálico
  '(?<![\\p{L}\\p{N}~])~(?=\\S)([^~\\n]*?\\S)~(?![\\p{L}\\p{N}~])', //   6 tachado
  '(https?:\\/\\/[^\\s<>"]*[^\\s<>".,;:!?)\\]\'"*_~`]|www\\.[^\\s<>"]*[^\\s<>".,;:!?)\\]\'"*_~`])', // 7 endereço solto
  MARCA_COR.source, //                                            8 cor, 9 texto
].join('|'), 'gu');

function link(href: string, conteudo: React.ReactNode, chave: string) {
  return (
    <a key={chave} href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
      {conteudo}
    </a>
  );
}

function emLinha(texto: string, chave: string): React.ReactNode[] {
  const saida: React.ReactNode[] = [];
  let ultimo = 0;
  let n = 0;
  for (const m of texto.matchAll(INLINE)) {
    const i = m.index ?? 0;
    if (i > ultimo) saida.push(texto.slice(ultimo, i));
    const k = `${chave}-${n++}`;
    if (m[1] !== undefined) saida.push(<code key={k} className="fmt-codigo">{m[1]}</code>);
    else if (m[2] !== undefined) saida.push(link(m[3], emLinha(m[2], k), k));
    else if (m[4] !== undefined) saida.push(<strong key={k}>{emLinha(m[4], k)}</strong>);
    else if (m[5] !== undefined) saida.push(<em key={k}>{emLinha(m[5], k)}</em>);
    else if (m[6] !== undefined) saida.push(<s key={k}>{emLinha(m[6], k)}</s>);
    else if (m[7] !== undefined) saida.push(link(m[7].startsWith('www.') ? `https://${m[7]}` : m[7], m[7], k));
    else if (m[8] !== undefined) saida.push(<span key={k} className={`fmt-cor fmt-cor-${m[8]}`}>{emLinha(m[9], k)}</span>);
    ultimo = i + m[0].length;
  }
  if (ultimo < texto.length) saida.push(texto.slice(ultimo));
  return saida;
}

type Bloco =
  | { tipo: 'texto'; linhas: string[] }
  | { tipo: 'lista'; itens: string[] }
  | { tipo: 'numerada'; inicio: number; itens: string[] }
  | { tipo: 'citacao'; linhas: string[] };

function blocosDe(parte: string): Bloco[] {
  const blocos: Bloco[] = [];
  for (const linha of parte.split('\n')) {
    const item = /^\s*[-•]\s+(.*)$/.exec(linha);
    const num = /^\s*(\d{1,4})[.)]\s+(.*)$/.exec(linha);
    const cit = /^>\s?(.*)$/.exec(linha);
    const fim = blocos[blocos.length - 1];
    if (item) {
      if (fim?.tipo === 'lista') fim.itens.push(item[1]); else blocos.push({ tipo: 'lista', itens: [item[1]] });
    } else if (num) {
      if (fim?.tipo === 'numerada') fim.itens.push(num[2]);
      else blocos.push({ tipo: 'numerada', inicio: Number(num[1]), itens: [num[2]] });
    } else if (cit) {
      if (fim?.tipo === 'citacao') fim.linhas.push(cit[1]); else blocos.push({ tipo: 'citacao', linhas: [cit[1]] });
    } else if (fim?.tipo === 'texto') {
      fim.linhas.push(linha);
    } else {
      blocos.push({ tipo: 'texto', linhas: [linha] });
    }
  }
  return blocos;
}

export function TextoFormatado({ texto }: { texto: string }) {
  // Blocos de código primeiro: dentro deles nada é interpretado.
  const partes = texto.split(/```\n?([\s\S]*?)\n?```/);
  return (
    <>
      {partes.map((parte, i) => {
        if (i % 2 === 1) return <pre key={i} className="fmt-bloco"><code>{parte}</code></pre>;
        // As quebras de linha logo antes/depois de um bloco de código já viram o próprio bloco.
        let limpa = parte;
        if (i > 0) limpa = limpa.replace(/^\n/, '');
        if (i < partes.length - 1) limpa = limpa.replace(/\n$/, '');
        if (!limpa) return null;
        return (
          <Fragment key={i}>
            {blocosDe(limpa).map((b, j) => {
              const k = `${i}-${j}`;
              if (b.tipo === 'lista') return <ul key={k} className="fmt-lista">{b.itens.map((t, x) => <li key={x}>{emLinha(t, `${k}-${x}`)}</li>)}</ul>;
              if (b.tipo === 'numerada') return <ol key={k} className="fmt-lista" start={b.inicio}>{b.itens.map((t, x) => <li key={x}>{emLinha(t, `${k}-${x}`)}</li>)}</ol>;
              if (b.tipo === 'citacao') return <blockquote key={k} className="fmt-citacao">{emLinha(b.linhas.join('\n'), k)}</blockquote>;
              return <span key={k} className="fmt-paragrafo">{emLinha(b.linhas.join('\n'), k)}</span>;
            })}
          </Fragment>
        );
      })}
    </>
  );
}
