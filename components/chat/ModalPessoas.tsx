'use client';

import { useMemo, useState } from 'react';
import { Avatar } from '@/components/Avatar';
import { ComStatus } from '@/components/chat/StatusChat';
import { IconeBusca, IconeX } from '@/components/icones';
import { TAMANHO_MAXIMO_NOME_GRUPO, type PessoaChat } from '@/lib/chat';

/**
 * Escolher pessoas para o chat. Três usos:
 * - conversa nova (uma pessoa, abre ao clicar);
 * - grupo novo (nome + várias pessoas);
 * - adicionar ao grupo (várias pessoas, sem as que já estão nele).
 */
export function ModalPessoas({
  titulo,
  subtitulo,
  pessoas,
  excluir,
  multiplo,
  pedirNome = false,
  rotuloConfirmar = 'Confirmar',
  aoFechar,
  aoConfirmar,
}: {
  titulo: string;
  subtitulo?: string;
  pessoas: PessoaChat[];
  excluir: string[];
  multiplo: boolean;
  pedirNome?: boolean;
  rotuloConfirmar?: string;
  aoFechar: () => void;
  /** Devolve false para manter o modal aberto (deu erro). */
  aoConfirmar: (ids: string[], nome: string) => Promise<boolean | void>;
}) {
  const [busca, setBusca] = useState('');
  const [nome, setNome] = useState('');
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [enviando, setEnviando] = useState(false);

  const visiveis = useMemo(() => {
    const fora = new Set(excluir);
    const termo = busca.trim().toLocaleLowerCase('pt-BR');
    return pessoas.filter((p) => !fora.has(p.id) && (!termo || p.nome.toLocaleLowerCase('pt-BR').includes(termo)));
  }, [pessoas, excluir, busca]);

  async function confirmar(ids: string[]) {
    if (enviando) return;
    setEnviando(true);
    const fechar = await aoConfirmar(ids, nome.trim());
    setEnviando(false);
    if (fechar !== false) aoFechar();
  }

  function clicar(id: string) {
    if (!multiplo) { void confirmar([id]); return; }
    setMarcadas((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  }

  const podeConfirmar = marcadas.size > 0 && (!pedirNome || nome.trim().length > 0);

  return (
    <>
      <div className="veu" onClick={aoFechar} />
      <div className="drive-modal chat-modal" role="dialog" aria-modal="true" aria-label={titulo}>
        <div className="drive-topo">
          <div>
            <div className="modal-titulo">{titulo}</div>
            {subtitulo && <div className="modal-sub">{subtitulo}</div>}
          </div>
          <button className="btn-icone" onClick={aoFechar} aria-label="Fechar">
            <IconeX size={18} />
          </button>
        </div>

        {pedirNome && (
          <div className="chat-modal-nome">
            <label className="rotulo" htmlFor="chat-nome-grupo">Nome do grupo</label>
            <input
              id="chat-nome-grupo"
              className="entrada"
              placeholder="Ex.: Fechamento fiscal"
              value={nome}
              maxLength={TAMANHO_MAXIMO_NOME_GRUPO}
              onChange={(e) => setNome(e.target.value)}
              autoFocus
            />
          </div>
        )}

        <div className="drive-barra">
          <div className="arq-busca arq-busca-lateral">
            <IconeBusca size={15} />
            <input
              className="entrada"
              placeholder="Buscar pessoa…"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              autoFocus={!pedirNome}
            />
          </div>
        </div>

        <div className="drive-lista">
          {pessoas.length === 0 ? (
            <div className="vazio"><p className="vazio-texto">Carregando…</p></div>
          ) : visiveis.length === 0 ? (
            <div className="vazio"><p className="vazio-texto">Ninguém com esse nome.</p></div>
          ) : (
            <ul className="drive-itens">
              {visiveis.map((p) => {
                const marcado = marcadas.has(p.id);
                return (
                  <li key={p.id}>
                    <button
                      className={`drive-item${marcado ? ' marcado' : ''}`}
                      onClick={() => clicar(p.id)}
                      aria-pressed={multiplo ? marcado : undefined}
                      disabled={enviando}
                    >
                      {multiplo && <span className={`drive-caixa${marcado ? ' marcada' : ''}`} aria-hidden="true" />}
                      <ComStatus id={p.id}><Avatar nome={p.nome} avatar={p.avatar} tamanho="sm" /></ComStatus>
                      <span className="drive-item-nome">{p.nome}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {multiplo && (
          <div className="drive-rodape">
            <span className="texto-suave">
              {marcadas.size === 0 ? 'Ninguém selecionado' : `${marcadas.size} ${marcadas.size === 1 ? 'pessoa' : 'pessoas'}`}
            </span>
            <div className="linha">
              <button className="btn btn-secundario" onClick={aoFechar}>Cancelar</button>
              <button
                className="btn btn-primario"
                onClick={() => void confirmar([...marcadas])}
                disabled={!podeConfirmar || enviando}
              >
                {rotuloConfirmar}
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
