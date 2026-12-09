'use client';

import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Avatar } from '@/components/Avatar';
import { editorParaMarcas, htmlDeMencao, marcasParaHtml, type NomeCor, CORES_TEXTO } from '@/lib/formato';
import { normalizarBusca } from '@/lib/emojis';

/**
 * O campo de escrever do chat, com a formatação à vista: a pessoa seleciona e
 * vê o negrito, a cor ou o link na hora — sem as marcas por trás. Usa a edição
 * nativa do navegador (contentEditable); a cada mudança, o conteúdo vira o
 * texto com marcas (lib/formato.ts), que é o que vai para o servidor.
 */

export type Formato = 'negrito' | 'italico' | 'tachado' | 'codigo' | 'blocoCodigo' | 'lista' | 'numerada' | 'citacao';
export type EstadoFormato = Partial<Record<Formato | 'link', boolean>>;

/** Quem pode ser marcado com @ (as pessoas da conversa, menos quem escreve). */
export type PessoaMencionavel = { id: string; nome: string; avatar?: string | null };

/** Quantas sugestões aparecem de uma vez. */
const MAXIMO_SUGESTOES = 6;

export type EditorHandle = {
  focar: () => void;
  /** Troca o conteúdo (texto com marcas) e põe o cursor no fim. */
  definir: (marcas: string) => void;
  limpar: () => void;
  inserirTexto: (t: string) => void;
  formatar: (f: Formato) => void;
  /** Cor do texto; null volta à cor normal. */
  colorir: (cor: NomeCor | null) => void;
  /** O texto selecionado (para o pedido de link). */
  selecionado: () => string;
  /** Cursor dentro de um link? (o botão de link então o desfaz). */
  dentroDeLink: () => boolean;
  /** Guarda a seleção antes de abrir um diálogo e devolve depois. */
  guardarSelecao: () => void;
  linkar: (url: string) => void;
  desfazerLink: () => void;
};

const COR_NORMAL = '#0f172a';
const escapar = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function exec(comando: string, valor?: string) {
  // execCommand é antigo, mas é o que todos os navegadores ainda suportam para
  // editar texto com formatação sem biblioteca — e mantém o desfazer (Ctrl+Z).
  document.execCommand(comando, false, valor);
}

export function EditorMensagem({
  ref, placeholder, rotulo, aoMudar, aoTeclar, aoColarArquivos, aoEstado, pessoas = [],
}: {
  pessoas?: PessoaMencionavel[];
  ref: React.Ref<EditorHandle>;
  placeholder: string;
  rotulo: string;
  aoMudar: (marcas: string) => void;
  aoTeclar: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  aoColarArquivos: (arquivos: File[]) => boolean;
  aoEstado?: (e: EstadoFormato) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const salva = useRef<Range | null>(null);

  /* ── Menções: "@" + começo do nome abre a lista de pessoas ── */
  const [mencao, setMencao] = useState<{ consulta: string; faixa: Range; x: number; y: number } | null>(null);
  const [escolhida, setEscolhida] = useState(0);
  const sugestoes = useMemo(() => {
    if (!mencao) return [];
    const q = normalizarBusca(mencao.consulta);
    return pessoas
      .filter((p) => !q || normalizarBusca(p.nome).split(/\s+/).some((w) => w.startsWith(q)) || normalizarBusca(p.nome).startsWith(q))
      .slice(0, MAXIMO_SUGESTOES);
  }, [mencao, pessoas]);

  /** Olha o texto logo antes do cursor: "@ana" (no começo ou depois de espaço) abre as sugestões. */
  const conferirMencao = () => {
    const s = window.getSelection();
    const no = s?.anchorNode;
    if (!s || !s.isCollapsed || !no || no.nodeType !== Node.TEXT_NODE || !el.current?.contains(no) || pessoas.length === 0) {
      setMencao(null);
      return;
    }
    // Dentro de código não há menção.
    if ((no.parentElement as HTMLElement | null)?.closest('code, pre')) { setMencao(null); return; }
    const antes = (no.textContent ?? '').slice(0, s.anchorOffset);
    const m = /(?:^|[\s(])@([\p{L}\p{N}._-]{0,30})$/u.exec(antes);
    if (!m) { setMencao(null); return; }
    const faixa = document.createRange();
    faixa.setStart(no, s.anchorOffset - m[1].length - 1);
    faixa.setEnd(no, s.anchorOffset);
    const r = faixa.getBoundingClientRect();
    if (mencao?.consulta !== m[1]) setEscolhida(0);
    setMencao({ consulta: m[1], faixa, x: r.left, y: r.top });
  };

  /** Troca o "@consulta" pelo bloquinho da pessoa (e um espaço para seguir escrevendo). */
  const mencionar = (p: PessoaMencionavel) => {
    if (!mencao || !el.current) return;
    el.current.focus();
    const s = window.getSelection();
    s?.removeAllRanges();
    s?.addRange(mencao.faixa);
    exec('insertHTML', `${htmlDeMencao(p.id, p.nome)}&nbsp;`);
    setMencao(null);
    avisar();
  };

  const ancestral = (seletor: string): HTMLElement | null => {
    const s = window.getSelection();
    const no = s?.anchorNode;
    if (!no || !el.current?.contains(no)) return null;
    const base = no instanceof HTMLElement ? no : no.parentElement;
    const achado = base?.closest<HTMLElement>(seletor) ?? null;
    return achado && el.current.contains(achado) ? achado : null;
  };

  const avisar = () => {
    const div = el.current;
    if (!div) return;
    const marcas = editorParaMarcas(div);
    div.classList.toggle('vazio', !marcas && !div.querySelector('li, pre, blockquote'));
    aoMudar(marcas);
  };

  const cursorNoFim = () => {
    const div = el.current;
    if (!div) return;
    div.focus();
    const r = document.createRange();
    r.selectNodeContents(div);
    r.collapse(false);
    const s = window.getSelection();
    s?.removeAllRanges();
    s?.addRange(r);
  };

  /** Garante o cursor dentro do campo (se estava fora, vai para o fim). */
  const garantirFoco = () => {
    const div = el.current;
    if (!div) return;
    const s = window.getSelection();
    const guardada = salva.current;
    if (guardada) {
      salva.current = null;
      div.focus();
      s?.removeAllRanges();
      s?.addRange(guardada);
      return;
    }
    if (!s?.anchorNode || !div.contains(s.anchorNode)) cursorNoFim();
    else div.focus();
  };

  /** Troca um elemento (code, blockquote, pre) pelo seu conteúdo — desfaz o formato. */
  const desembrulhar = (alvo: HTMLElement) => {
    const r = document.createRange();
    r.selectNodeContents(alvo);
    const s = window.getSelection();
    s?.removeAllRanges();
    s?.addRange(r);
    exec('insertText', alvo.textContent ?? '');
  };

  useImperativeHandle(ref, () => ({
    focar: () => garantirFoco(),
    definir: (marcas) => {
      if (!el.current) return;
      el.current.innerHTML = marcasParaHtml(marcas);
      cursorNoFim();
      avisar();
    },
    limpar: () => {
      if (!el.current) return;
      el.current.innerHTML = '';
      avisar();
    },
    inserirTexto: (t) => { garantirFoco(); exec('insertText', t); },
    formatar: (f) => {
      garantirFoco();
      switch (f) {
        case 'negrito': exec('bold'); break;
        case 'italico': exec('italic'); break;
        case 'tachado': exec('strikeThrough'); break;
        case 'lista': exec('insertUnorderedList'); break;
        case 'numerada': exec('insertOrderedList'); break;
        case 'citacao': {
          const q = ancestral('blockquote');
          if (q) desembrulhar(q); else exec('formatBlock', 'blockquote');
          break;
        }
        case 'blocoCodigo': {
          const p = ancestral('pre');
          if (p) desembrulhar(p); else exec('formatBlock', 'pre');
          break;
        }
        case 'codigo': {
          const c = ancestral('code');
          if (c) { desembrulhar(c); break; }
          const sel = window.getSelection()?.toString() ?? '';
          if (sel) exec('insertHTML', `<code>${escapar(sel)}</code>${String.fromCharCode(0x200b)}`);
          break;
        }
      }
      avisar();
    },
    colorir: (cor) => {
      garantirFoco();
      exec('styleWithCSS', 'true');
      exec('foreColor', cor ? CORES_TEXTO.find((c) => c.nome === cor)!.hex : COR_NORMAL);
      exec('styleWithCSS', 'false');
      avisar();
    },
    selecionado: () => {
      const s = window.getSelection();
      return s && el.current?.contains(s.anchorNode) ? s.toString() : '';
    },
    dentroDeLink: () => Boolean(ancestral('a')),
    guardarSelecao: () => {
      const s = window.getSelection();
      salva.current = s && s.rangeCount && el.current?.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null;
    },
    linkar: (url) => {
      garantirFoco();
      const sel = window.getSelection()?.toString() ?? '';
      if (sel.trim()) exec('createLink', url);
      else exec('insertHTML', `<a href="${escapar(url)}">${escapar(url)}</a>&nbsp;`);
      avisar();
    },
    desfazerLink: () => {
      garantirFoco();
      const a = ancestral('a');
      if (a) {
        const r = document.createRange();
        r.selectNodeContents(a);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(r);
      }
      exec('unlink');
      avisar();
    },
  }));

  /* Quais formatos estão ligados onde está o cursor (acende os botões da barra). */
  useEffect(() => {
    if (!aoEstado) return;
    const ao = () => {
      const s = window.getSelection();
      if (!s?.anchorNode || !el.current?.contains(s.anchorNode)) return;
      const q = (c: string) => { try { return document.queryCommandState(c); } catch { return false; } };
      aoEstado({
        negrito: q('bold'),
        italico: q('italic'),
        tachado: q('strikeThrough'),
        lista: q('insertUnorderedList'),
        numerada: q('insertOrderedList'),
        citacao: Boolean(ancestral('blockquote')),
        codigo: Boolean(ancestral('code')),
        blocoCodigo: Boolean(ancestral('pre')),
        link: Boolean(ancestral('a')),
      });
    };
    document.addEventListener('selectionchange', ao);
    return () => document.removeEventListener('selectionchange', ao);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aoEstado]);

  const listaMencoes = mencao && sugestoes.length > 0 && typeof document !== 'undefined'
    ? createPortal(
      <div
        className="mencoes-sugestoes"
        role="listbox"
        aria-label="Mencionar alguém"
        style={{ left: Math.min(mencao.x, window.innerWidth - 268), bottom: window.innerHeight - mencao.y + 8 }}
      >
        <div className="mencoes-titulo">Mencionar</div>
        {sugestoes.map((p, i) => (
          <button
            key={p.id}
            type="button"
            role="option"
            aria-selected={i === escolhida}
            className={`mencoes-item${i === escolhida ? ' ativa' : ''}`}
            // Sem tirar o foco do campo: a menção entra onde estava o "@".
            onMouseDown={(ev) => { ev.preventDefault(); mencionar(p); }}
            onMouseEnter={() => setEscolhida(i)}
          >
            <Avatar nome={p.nome} avatar={p.avatar ?? null} tamanho="sm" />
            <span className="mencoes-nome">{p.nome}</span>
          </button>
        ))}
        <div className="mencoes-dica">↑↓ para escolher · Enter para marcar</div>
      </div>,
      document.body,
    )
    : null;

  return (
    <>
    {listaMencoes}
    <div
      ref={el}
      className="chat-campo chat-editor vazio"
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label={rotulo}
      data-placeholder={placeholder}
      spellCheck
      onInput={() => { avisar(); conferirMencao(); }}
      onKeyUp={(e) => { if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') conferirMencao(); }}
      onMouseUp={conferirMencao}
      onBlur={() => setMencao(null)}
      // Voltou a escrever direto no campo: a posição guardada (de um diálogo) não vale mais.
      onFocus={() => { salva.current = null; }}
      onKeyDown={(e) => {
        // Lista de menções aberta: as setas escolhem, Enter/Tab confirmam, Esc fecha.
        if (mencao && sugestoes.length > 0 && !e.nativeEvent.isComposing) {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const passo = e.key === 'ArrowDown' ? 1 : -1;
            setEscolhida((i) => (i + passo + sugestoes.length) % sugestoes.length);
            return;
          }
          if (e.key === 'Enter' || e.key === 'Tab') {
            e.preventDefault();
            mencionar(sugestoes[Math.min(escolhida, sugestoes.length - 1)]);
            return;
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setMencao(null);
            return;
          }
        }
        aoTeclar(e);
        if (e.defaultPrevented) return;
        if (e.key === 'Enter' && e.shiftKey && !e.nativeEvent.isComposing) {
          // Shift+Enter: numa lista, novo item; fora dela, nova linha.
          e.preventDefault();
          exec(ancestral('li') ? 'insertParagraph' : 'insertLineBreak');
          avisar();
        }
      }}
      onPaste={(e) => {
        const arquivos = Array.from(e.clipboardData.files);
        if (arquivos.length > 0 && aoColarArquivos(arquivos)) { e.preventDefault(); return; }
        // Colar entra como texto simples: formatação de fora (Word, sites) não vem junto.
        e.preventDefault();
        exec('insertText', e.clipboardData.getData('text/plain'));
      }}
      onDrop={(e) => {
        // Arquivos soltos são tratados pela conversa (anexos); texto solto entra simples.
        if (e.dataTransfer.files.length > 0) { e.preventDefault(); return; }
        const t = e.dataTransfer.getData('text/plain');
        if (t) { e.preventDefault(); exec('insertText', t); }
      }}
    />
    </>
  );
}
