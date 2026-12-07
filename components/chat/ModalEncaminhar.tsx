'use client';

import { useMemo, useState } from 'react';
import { Avatar } from '@/components/Avatar';
import { useChat } from '@/components/chat/ProvedorChat';
import { ComStatus } from '@/components/chat/StatusChat';
import { IconeBusca, IconeEncaminhar, IconeEquipe, IconeX } from '@/components/icones';
import {
  citacaoDe, MAXIMO_DESTINOS_ENCAMINHAR, outraPessoa, tituloDaConversa, type MensagemUI,
} from '@/lib/chat';

type Destino =
  | { tipo: 'conversa'; id: string; nome: string; grupo: boolean; pessoaId: string | null }
  | { tipo: 'pessoa'; id: string; nome: string };

/**
 * Escolher para onde encaminhar uma mensagem: as conversas que a pessoa já tem
 * (diretas e grupos) e, depois, quem ainda não tem conversa com ela.
 */
export function ModalEncaminhar({
  mensagens, aoFechar, aoEncaminhar,
}: {
  mensagens: MensagemUI[];
  aoFechar: () => void;
  /** Devolve false para manter o modal aberto (deu erro). */
  aoEncaminhar: (conversas: string[], pessoas: string[]) => Promise<boolean>;
}) {
  const chat = useChat()!;
  const [busca, setBusca] = useState('');
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [enviando, setEnviando] = useState(false);

  const destinos = useMemo<Destino[]>(() => {
    const lista: Destino[] = [];
    const comConversa = new Set<string>();
    for (const c of chat.conversas ?? []) {
      const outra = c.tipo === 'DIRETA' ? outraPessoa(c, chat.meuId) : null;
      if (c.tipo === 'DIRETA') {
        if (!outra?.ativo) continue; // conta desativada não recebe nada novo
        comConversa.add(outra.id);
      }
      lista.push({ tipo: 'conversa', id: c.id, nome: tituloDaConversa(c, chat.meuId), grupo: c.tipo === 'GRUPO', pessoaId: outra?.id ?? null });
    }
    for (const p of chat.pessoas) {
      if (p.id === chat.meuId || comConversa.has(p.id)) continue;
      lista.push({ tipo: 'pessoa', id: p.id, nome: p.nome });
    }
    return lista;
  }, [chat.conversas, chat.pessoas, chat.meuId]);

  const termo = busca.trim().toLocaleLowerCase('pt-BR');
  const visiveis = destinos.filter((d) => !termo || d.nome.toLocaleLowerCase('pt-BR').includes(termo));
  const recentes = visiveis.filter((d) => d.tipo === 'conversa');
  const outras = visiveis.filter((d) => d.tipo === 'pessoa');
  const chaveDe = (d: Destino) => `${d.tipo}:${d.id}`;
  const cheio = marcados.size >= MAXIMO_DESTINOS_ENCAMINHAR;

  function alternar(d: Destino) {
    setMarcados((m) => {
      const n = new Set(m);
      const k = chaveDe(d);
      if (n.has(k)) n.delete(k);
      else if (n.size < MAXIMO_DESTINOS_ENCAMINHAR) n.add(k);
      return n;
    });
  }

  async function confirmar() {
    if (enviando || marcados.size === 0) return;
    setEnviando(true);
    const conversas: string[] = [];
    const pessoas: string[] = [];
    for (const k of marcados) {
      const [tipo, id] = k.split(':');
      (tipo === 'conversa' ? conversas : pessoas).push(id);
    }
    const ok = await aoEncaminhar(conversas, pessoas);
    setEnviando(false);
    if (ok) aoFechar();
  }

  const previa = mensagens.length === 1
    ? citacaoDe(mensagens[0]).trecho || 'Mensagem'
    : `${mensagens.length} mensagens`;
  const item = (d: Destino) => {
    const marcado = marcados.has(chaveDe(d));
    const foto = d.tipo === 'conversa' && d.grupo
      ? <span className="avatar avatar-sm chat-avatar-grupo"><IconeEquipe size={14} /></span>
      : <Avatar nome={d.nome} avatar={chat.avatarDe(d.tipo === 'pessoa' ? d.id : d.pessoaId ?? '')} tamanho="sm" />;
    const pessoaId = d.tipo === 'pessoa' ? d.id : d.pessoaId;
    return (
      <li key={chaveDe(d)}>
        <button
          className={`drive-item${marcado ? ' marcado' : ''}`}
          onClick={() => alternar(d)}
          aria-pressed={marcado}
          disabled={enviando || (!marcado && cheio)}
        >
          <span className={`drive-caixa${marcado ? ' marcada' : ''}`} aria-hidden="true" />
          {pessoaId ? <ComStatus id={pessoaId}>{foto}</ComStatus> : foto}
          <span className="drive-item-nome">{d.nome}</span>
          {d.tipo === 'conversa' && d.grupo && <span className="chat-encaminhar-tipo">Grupo</span>}
        </button>
      </li>
    );
  };

  return (
    <>
      <div className="veu" onClick={aoFechar} />
      <div className="drive-modal chat-modal" role="dialog" aria-modal="true" aria-label="Encaminhar mensagem">
        <div className="drive-topo">
          <div>
            <div className="modal-titulo">{mensagens.length > 1 ? `Encaminhar ${mensagens.length} mensagens` : 'Encaminhar mensagem'}</div>
            <div className="modal-sub">Escolha até {MAXIMO_DESTINOS_ENCAMINHAR} conversas ou pessoas.</div>
          </div>
          <button className="btn-icone" onClick={aoFechar} aria-label="Fechar">
            <IconeX size={18} />
          </button>
        </div>

        <div className="chat-encaminhar-previa">
          <IconeEncaminhar size={15} />
          <span>{previa}</span>
        </div>

        <div className="drive-barra">
          <div className="arq-busca arq-busca-lateral">
            <IconeBusca size={15} />
            <input
              className="entrada"
              placeholder="Buscar conversa ou pessoa…"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              autoFocus
            />
          </div>
        </div>

        <div className="drive-lista">
          {visiveis.length === 0 ? (
            <div className="vazio"><p className="vazio-texto">{termo ? 'Nada com esse nome.' : 'Carregando…'}</p></div>
          ) : (
            <>
              {recentes.length > 0 && <div className="chat-encaminhar-grupo">Conversas</div>}
              <ul className="drive-itens">{recentes.map(item)}</ul>
              {outras.length > 0 && <div className="chat-encaminhar-grupo">Outras pessoas</div>}
              <ul className="drive-itens">{outras.map(item)}</ul>
            </>
          )}
        </div>

        <div className="drive-rodape">
          <span className="texto-suave">
            {marcados.size === 0 ? 'Nada selecionado' : `${marcados.size} selecionad${marcados.size === 1 ? 'a' : 'as'}`}
          </span>
          <div className="linha">
            <button className="btn btn-secundario" onClick={aoFechar}>Cancelar</button>
            <button className="btn btn-primario" onClick={() => void confirmar()} disabled={marcados.size === 0 || enviando}>
              <IconeEncaminhar size={16} /> {enviando ? 'Encaminhando…' : 'Encaminhar'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
