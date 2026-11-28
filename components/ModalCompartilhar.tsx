'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar } from '@/components/Avatar';
import { IconeBusca, IconeX } from '@/components/icones';
import type { PessoaCompartilhavel } from '@/lib/documentos';
import type { Notificar } from '@/lib/tipos';

/**
 * Escolher com quem uma pasta ou um arquivo fica compartilhado.
 *
 * Serve para quem ainda não tem a área de documentos: a pessoa passa a ver só
 * o que recebeu, sem poder alterar. Quem já vê a área inteira aparece na lista
 * sem caixa de marcar — compartilhar não mudaria nada para ela.
 */
export function ModalCompartilhar({
  alvo,
  nome,
  aoFechar,
  aoSalvar,
  notificar,
}: {
  alvo: { pastaId: string } | { documentoId: string };
  nome: string;
  aoFechar: () => void;
  /** Recebe com quantas pessoas o item ficou compartilhado. */
  aoSalvar: (quantos: number) => void;
  notificar: Notificar;
}) {
  const [pessoas, setPessoas] = useState<PessoaCompartilhavel[] | null>(null);
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [busca, setBusca] = useState('');
  const [salvando, setSalvando] = useState(false);
  const ehPasta = 'pastaId' in alvo;
  const consulta = ehPasta ? `pastaId=${alvo.pastaId}` : `documentoId=${alvo.documentoId}`;
  // Em ref: a tela pai recria essas funções a cada render, e a lista não pode
  // ser recarregada (perdendo o que foi marcado) por causa disso.
  const fechar = useRef(aoFechar);
  const avisar = useRef(notificar);
  fechar.current = aoFechar;
  avisar.current = notificar;

  useEffect(() => {
    let vivo = true;
    (async () => {
      const res = await fetch(`/api/documentos/compartilhamentos?${consulta}`);
      const dados = await res.json().catch(() => null);
      if (!vivo) return;
      if (!res.ok || !dados) {
        avisar.current(dados?.erro ?? 'Não foi possível carregar as pessoas.', 'erro');
        fechar.current();
        return;
      }
      setPessoas(dados.pessoas);
      setMarcadas(new Set(dados.atuais));
    })();
    return () => { vivo = false; };
  }, [consulta]);

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar.current(); };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, []);

  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const lista = pessoas ?? [];
    return termo ? lista.filter((p) => p.nome.toLowerCase().includes(termo)) : lista;
  }, [pessoas, busca]);

  function alternar(id: string) {
    setMarcadas((atual) => {
      const nova = new Set(atual);
      if (nova.has(id)) nova.delete(id); else nova.add(id);
      return nova;
    });
  }

  async function salvar() {
    setSalvando(true);
    const res = await fetch('/api/documentos/compartilhamentos', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...alvo, usuarioIds: [...marcadas] }),
    });
    const dados = await res.json().catch(() => null);
    setSalvando(false);
    if (!res.ok) {
      notificar(dados?.erro ?? 'Não foi possível salvar o compartilhamento.', 'erro');
      return;
    }
    const quantos = dados.compartilhadoCom as number;
    notificar(
      quantos === 0
        ? `"${nome}" não está mais compartilhado.`
        : `"${nome}" compartilhado com ${quantos} ${quantos === 1 ? 'pessoa' : 'pessoas'}.`,
      'ok',
    );
    aoSalvar(quantos);
  }

  const total = [...marcadas].filter((id) => pessoas?.some((p) => p.id === id && !p.acessoCompleto)).length;

  return (
    <>
      <div className="veu" onClick={aoFechar} />
      <div className="drive-modal" role="dialog" aria-modal="true" aria-label={`Compartilhar ${nome}`}>
        <div className="drive-topo">
          <div>
            <div className="modal-titulo">Compartilhar {ehPasta ? 'pasta' : 'arquivo'}</div>
            <div className="modal-sub">
              “{nome}”. Quem você marcar passa a ver{ehPasta ? ' esta pasta e tudo o que há dentro dela' : ' este arquivo'}
              , só para leitura e download.
            </div>
          </div>
          <button className="btn-icone" onClick={aoFechar} aria-label="Fechar">
            <IconeX size={18} />
          </button>
        </div>

        <div className="drive-barra">
          <div className="arq-busca arq-busca-lateral">
            <IconeBusca size={15} />
            <input
              className="entrada"
              placeholder="Buscar pessoa…"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              autoFocus
            />
          </div>
        </div>

        <div className="drive-lista">
          {pessoas === null ? (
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
                      className={`drive-item${marcado && !p.acessoCompleto ? ' marcado' : ''}`}
                      onClick={() => !p.acessoCompleto && alternar(p.id)}
                      disabled={p.acessoCompleto}
                      aria-pressed={marcado}
                    >
                      {!p.acessoCompleto && (
                        <span className={`drive-caixa${marcado ? ' marcada' : ''}`} aria-hidden="true" />
                      )}
                      <Avatar nome={p.nome} avatar={p.avatar} tamanho="sm" />
                      <span className="drive-item-nome">{p.nome}</span>
                      {p.acessoCompleto && (
                        <span className="drive-item-meta">Já vê todos os documentos</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="drive-rodape">
          <span className="texto-suave">
            {total === 0 ? 'Ninguém selecionado' : `${total} ${total === 1 ? 'pessoa' : 'pessoas'}`}
          </span>
          <div className="linha">
            <button className="btn btn-secundario" onClick={aoFechar}>Cancelar</button>
            <button className="btn btn-primario" onClick={salvar} disabled={salvando || pessoas === null}>
              {salvando ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
