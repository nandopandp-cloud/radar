'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { IconeBusca, IconeRelogio, IconeX } from '@/components/icones';
import { buscarEmojis, GRUPOS_EMOJI, lembrarEmoji, lerEmojisRecentes } from '@/lib/emojis';

/**
 * A grade de emojis com busca em português, abas por grupo e os recentes
 * deste navegador. Serve ao campo de escrever e às reações (o "+").
 * Quem usa decide onde ela aparece e quando fecha.
 */
export function PainelEmojis({
  aoEscolher, focarBusca = false, destacado, rotulo = 'Emojis', aoIrParaBusca,
}: {
  aoEscolher: (emoji: string) => void;
  /** Logo antes de a busca ganhar o foco (o campo de escrever guarda onde estava o cursor). */
  aoIrParaBusca?: () => void;
  /** Põe o cursor na busca ao abrir (no celular não: abriria o teclado à toa). */
  focarBusca?: boolean;
  /** Emoji já escolhido (a própria reação), aparece marcado. */
  destacado?: string | null;
  rotulo?: string;
}) {
  const [busca, setBusca] = useState('');
  const [recentes, setRecentes] = useState<string[]>(lerEmojisRecentes);
  const [aba, setAba] = useState<string>(recentes.length > 0 ? 'recentes' : GRUPOS_EMOJI[0].id);
  const [sobre, setSobre] = useState<string | null>(null);
  const lista = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focarBusca && window.matchMedia('(hover: hover)').matches) campo.current?.focus({ preventScroll: true });
  }, [focarBusca]);

  const grupos = useMemo(() => [
    ...(recentes.length > 0 ? [{ id: 'recentes', nome: 'Usados recentemente', icone: '', emojis: recentes.map((e) => ({ e, p: '' })) }] : []),
    ...GRUPOS_EMOJI,
  ], [recentes]);
  const achados = useMemo(() => (busca.trim() ? buscarEmojis(busca) : null), [busca]);
  const nomes = useMemo(() => {
    const m = new Map<string, string>();
    for (const gr of GRUPOS_EMOJI) for (const { e, p } of gr.emojis) if (!m.has(e)) m.set(e, p.split(' ').slice(0, 3).join(', '));
    return m;
  }, []);

  function escolher(emoji: string) {
    setRecentes(lembrarEmoji(emoji));
    aoEscolher(emoji);
  }

  function irPara(id: string) {
    setBusca('');
    setAba(id);
    // Espera a grade voltar (se estava na busca) e rola até o grupo.
    requestAnimationFrame(() => {
      const alvo = lista.current?.querySelector<HTMLElement>(`[data-grupo="${id}"]`);
      if (alvo && lista.current) lista.current.scrollTo({ top: alvo.offsetTop - 4, behavior: 'smooth' });
    });
  }

  /* A aba acompanha a rolagem. */
  function aoRolar() {
    const caixa = lista.current;
    if (!caixa || achados) return;
    let atual = grupos[0]?.id;
    for (const sec of Array.from(caixa.querySelectorAll<HTMLElement>('[data-grupo]'))) {
      if (sec.offsetTop - caixa.scrollTop <= 24) atual = sec.dataset.grupo!;
    }
    if (atual && atual !== aba) setAba(atual);
  }

  const botao = (e: string, chave: string) => (
    <button
      key={chave}
      type="button"
      className={`emojis-item${destacado === e ? ' ativo' : ''}`}
      // Não tira o foco do campo de escrever: o emoji entra onde o cursor estava.
      onMouseDown={(ev) => ev.preventDefault()}
      onClick={() => escolher(e)}
      onMouseEnter={() => setSobre(e)}
      onFocus={() => setSobre(e)}
      aria-label={nomes.get(e) ? `${e} ${nomes.get(e)}` : e}
    >
      {e}
    </button>
  );

  return (
    <div className="emojis-painel" role="dialog" aria-label={rotulo} onMouseLeave={() => setSobre(null)}>
      <div className="emojis-busca">
        <IconeBusca size={15} />
        <input
          ref={campo}
          onPointerDown={aoIrParaBusca}
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && achados?.[0]) { e.preventDefault(); escolher(achados[0]); }
          }}
          placeholder="Buscar emoji (ex.: joia, café, prazo)"
          aria-label="Buscar emoji"
          maxLength={40}
        />
        {busca && (
          <button type="button" className="emojis-limpar" onClick={() => { setBusca(''); campo.current?.focus(); }} aria-label="Limpar busca">
            <IconeX size={13} />
          </button>
        )}
      </div>
      {!achados && (
        <div className="emojis-abas" role="tablist" aria-label="Grupos de emojis">
          {grupos.map((gr) => (
            <button
              key={gr.id}
              type="button"
              role="tab"
              aria-selected={aba === gr.id}
              className={`emojis-aba${aba === gr.id ? ' ativa' : ''}`}
              onMouseDown={(ev) => ev.preventDefault()}
              onClick={() => irPara(gr.id)}
              title={gr.nome}
              aria-label={gr.nome}
            >
              {gr.id === 'recentes' ? <IconeRelogio size={15} /> : gr.icone}
            </button>
          ))}
        </div>
      )}
      <div className="emojis-lista" ref={lista} onScroll={aoRolar}>
        {achados ? (
          achados.length > 0 ? (
            <div className="emojis-grade">{achados.map((e) => botao(e, e))}</div>
          ) : (
            <p className="emojis-vazio">Nenhum emoji para “{busca.trim()}”.</p>
          )
        ) : grupos.map((gr) => (
          <section key={gr.id} data-grupo={gr.id}>
            <div className="emojis-grupo">{gr.nome}</div>
            <div className="emojis-grade">{[...new Set(gr.emojis.map((x) => x.e))].map((e) => botao(e, `${gr.id}-${e}`))}</div>
          </section>
        ))}
      </div>
      <div className="emojis-rodape" aria-hidden>
        {sobre ? (
          <>
            <span className="emojis-rodape-emoji">{sobre}</span>
            <span className="emojis-rodape-nome">{nomes.get(sobre) ?? ''}</span>
          </>
        ) : (
          <span className="emojis-rodape-nome">Escolha um emoji</span>
        )}
      </div>
    </div>
  );
}
