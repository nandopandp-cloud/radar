'use client';

import { lerBlocos, type Trecho } from '@/lib/formato';

/**
 * Mostra o texto de uma mensagem com a formatação aplicada (a leitura das
 * marcas fica em lib/formato.ts). Monta elementos React — nunca HTML cru —,
 * então nada do que a pessoa digita vira código na tela. Links só http(s),
 * abrindo em outra aba.
 */

function trechos(lista: Trecho[], chave: string, meuId?: string): React.ReactNode[] {
  return lista.map((t, i) => {
    const k = `${chave}-${i}`;
    switch (t.t) {
      case 'texto': return t.v;
      case 'codigo': return <code key={k} className="fmt-codigo">{t.v}</code>;
      case 'negrito': return <strong key={k}>{trechos(t.filhos, k, meuId)}</strong>;
      case 'italico': return <em key={k}>{trechos(t.filhos, k, meuId)}</em>;
      case 'tachado': return <s key={k}>{trechos(t.filhos, k, meuId)}</s>;
      case 'cor': return <span key={k} className={`fmt-cor fmt-cor-${t.cor}`}>{trechos(t.filhos, k, meuId)}</span>;
      case 'mencao':
        return (
          <span key={k} className={`fmt-mencao${t.id === meuId ? ' eu' : ''}`} title={t.id === meuId ? 'Você foi mencionado' : t.nome}>
            @{t.nome}
          </span>
        );
      case 'link':
        return (
          <a key={k} href={t.href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
            {trechos(t.filhos, k, meuId)}
          </a>
        );
    }
  });
}

/** `meuId` destaca as menções a quem está lendo. */
export function TextoFormatado({ texto, meuId }: { texto: string; meuId?: string }) {
  return (
    <>
      {lerBlocos(texto).map((b, i) => {
        const k = String(i);
        switch (b.t) {
          case 'codigo': return <pre key={k} className="fmt-bloco"><code>{b.v}</code></pre>;
          case 'lista': return <ul key={k} className="fmt-lista">{b.itens.map((x, j) => <li key={j}>{trechos(x, `${k}-${j}`, meuId)}</li>)}</ul>;
          case 'numerada': return <ol key={k} className="fmt-lista" start={b.inicio}>{b.itens.map((x, j) => <li key={j}>{trechos(x, `${k}-${j}`, meuId)}</li>)}</ol>;
          case 'citacao': return <blockquote key={k} className="fmt-citacao">{trechos(b.trechos, k, meuId)}</blockquote>;
          case 'paragrafo': return <span key={k} className="fmt-paragrafo">{trechos(b.trechos, k, meuId)}</span>;
        }
      })}
    </>
  );
}
