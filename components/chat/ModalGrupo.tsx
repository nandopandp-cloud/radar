'use client';

import { useState } from 'react';
import { Avatar } from '@/components/Avatar';
import { ComStatus } from '@/components/chat/StatusChat';
import { useDialogo } from '@/components/Dialogo';
import { MenuAcoes, type AcaoMenu } from '@/components/MenuAcoes';
import { IconeUsuarioMais, IconeX } from '@/components/icones';
import { ModalPessoas } from '@/components/chat/ModalPessoas';
import { useChat } from '@/components/chat/ProvedorChat';
import { TAMANHO_MAXIMO_NOME_GRUPO, type ConversaUI } from '@/lib/chat';
import type { Notificar } from '@/lib/tipos';

/**
 * Detalhes do grupo: nome, membros e o que cada um pode fazer. Administrador
 * renomeia, adiciona, remove e promove; qualquer membro pode sair.
 */
export function ModalGrupo({
  conversa,
  notificar,
  aoFechar,
}: {
  conversa: ConversaUI;
  notificar: Notificar;
  aoFechar: () => void;
}) {
  const chat = useChat()!;
  const { confirmar } = useDialogo();
  const [nome, setNome] = useState(conversa.nome ?? '');
  const [adicionando, setAdicionando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const admin = conversa.souAdministrador;

  async function pedir(url: string, init: RequestInit, sucesso?: string): Promise<boolean> {
    setOcupado(true);
    const res = await fetch(url, {
      ...init,
      headers: init.body ? { 'content-type': 'application/json' } : undefined,
    }).catch(() => null);
    const dados = await res?.json().catch(() => null);
    setOcupado(false);
    if (!res?.ok) {
      notificar(dados?.erro ?? 'Não foi possível concluir.', 'erro');
      return false;
    }
    if (dados && 'id' in dados) chat.guardarConversa(dados as ConversaUI);
    if (sucesso) notificar(sucesso, 'ok');
    return true;
  }

  const base = `/api/chat/conversas/${conversa.id}`;

  async function salvarNome() {
    const limpo = nome.trim();
    if (!limpo || limpo === conversa.nome) return;
    await pedir(base, { method: 'PATCH', body: JSON.stringify({ nome: limpo }) }, 'Nome do grupo atualizado.');
  }

  async function remover(id: string, nomePessoa: string) {
    const ok = await confirmar({
      titulo: `Remover ${nomePessoa}?`,
      mensagem: 'A pessoa deixa de ver este grupo e as mensagens dele.',
      confirmar: 'Remover',
      tom: 'perigo',
    });
    if (ok) await pedir(`${base}/membros/${id}`, { method: 'DELETE' }, `${nomePessoa} saiu do grupo.`);
  }

  async function sair() {
    const ok = await confirmar({
      titulo: 'Sair do grupo?',
      mensagem: 'Você deixa de ver este grupo e as mensagens dele. Para voltar, um administrador precisa adicionar você de novo.',
      confirmar: 'Sair do grupo',
      tom: 'perigo',
    });
    if (!ok) return;
    if (await pedir(`${base}/membros/${chat.meuId}`, { method: 'DELETE' }, 'Você saiu do grupo.')) {
      chat.tirarConversa(conversa.id);
      aoFechar();
    }
  }

  async function apagar() {
    const ok = await confirmar({
      titulo: `Apagar o grupo "${conversa.nome}"?`,
      mensagem: 'O grupo e todas as mensagens somem para todos os membros. Não dá para desfazer.',
      confirmar: 'Apagar grupo',
      tom: 'perigo',
    });
    if (!ok) return;
    if (await pedir(base, { method: 'DELETE' }, 'Grupo apagado.')) {
      chat.tirarConversa(conversa.id);
      aoFechar();
    }
  }

  if (adicionando) {
    return (
      <ModalPessoas
        titulo="Adicionar ao grupo"
        subtitulo={`Quem entrar vê as mensagens de "${conversa.nome}", inclusive as anteriores.`}
        pessoas={chat.pessoas}
        excluir={conversa.participantes.map((p) => p.id)}
        multiplo
        rotuloConfirmar="Adicionar"
        aoFechar={() => setAdicionando(false)}
        aoConfirmar={async (ids) => {
          const ok = await pedir(`${base}/membros`, { method: 'POST', body: JSON.stringify({ usuarioIds: ids }) });
          if (ok) notificar(ids.length === 1 ? 'Pessoa adicionada.' : `${ids.length} pessoas adicionadas.`, 'ok');
          return ok;
        }}
      />
    );
  }

  return (
    <>
      <div className="veu" onClick={aoFechar} />
      <div className="drive-modal chat-modal" role="dialog" aria-modal="true" aria-label="Detalhes do grupo">
        <div className="drive-topo">
          <div>
            <div className="modal-titulo">Detalhes do grupo</div>
            <div className="modal-sub">
              {conversa.participantes.length} {conversa.participantes.length === 1 ? 'pessoa' : 'pessoas'}
              {admin ? ' · você é administrador(a)' : ''}
            </div>
          </div>
          <button className="btn-icone" onClick={aoFechar} aria-label="Fechar">
            <IconeX size={18} />
          </button>
        </div>

        <div className="chat-modal-nome">
          <label className="rotulo" htmlFor="chat-grupo-nome">Nome</label>
          {admin ? (
            <div className="linha">
              <input
                id="chat-grupo-nome"
                className="entrada"
                value={nome}
                maxLength={TAMANHO_MAXIMO_NOME_GRUPO}
                onChange={(e) => setNome(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void salvarNome(); }}
              />
              <button
                className="btn btn-secundario"
                onClick={() => void salvarNome()}
                disabled={ocupado || !nome.trim() || nome.trim() === conversa.nome}
              >
                Salvar
              </button>
            </div>
          ) : (
            <div className="chat-grupo-nome">{conversa.nome}</div>
          )}
        </div>

        <div className="chat-membros-topo">
          <span className="rotulo">Membros</span>
          {admin && (
            <button className="btn btn-plano btn-pequeno" onClick={() => setAdicionando(true)} disabled={ocupado}>
              <IconeUsuarioMais size={15} /> Adicionar pessoas
            </button>
          )}
        </div>

        <div className="drive-lista">
          <ul className="drive-itens">
            {conversa.participantes.map((p) => {
              const souEu = p.id === chat.meuId;
              const acoes: AcaoMenu[] = admin && !souEu
                ? [
                    p.administrador
                      ? {
                          rotulo: 'Tirar de administrador',
                          aoEscolher: () => void pedir(`${base}/membros/${p.id}`, {
                            method: 'PATCH', body: JSON.stringify({ administrador: false }),
                          }),
                        }
                      : {
                          rotulo: 'Tornar administrador',
                          aoEscolher: () => void pedir(`${base}/membros/${p.id}`, {
                            method: 'PATCH', body: JSON.stringify({ administrador: true }),
                          }),
                        },
                    { rotulo: 'Remover do grupo', perigo: true, separar: true, aoEscolher: () => void remover(p.id, p.nome) },
                  ]
                : [];
              return (
                <li key={p.id} className="chat-membro">
                  <ComStatus id={p.id}><Avatar nome={p.nome} avatar={chat.avatarDe(p.id)} tamanho="sm" /></ComStatus>
                  <span className="drive-item-nome">
                    {p.nome}{souEu ? ' (você)' : ''}
                    {!p.ativo && <span className="chat-membro-inativo"> · conta desativada</span>}
                  </span>
                  {p.administrador && <span className="chat-selo-admin">Administrador</span>}
                  <MenuAcoes acoes={acoes} rotulo={`Ações para ${p.nome}`} desabilitado={ocupado} />
                </li>
              );
            })}
          </ul>
        </div>

        <div className="drive-rodape">
          <button className="btn btn-secundario" onClick={() => void sair()} disabled={ocupado}>Sair do grupo</button>
          {admin && (
            <button className="btn chat-btn-perigo" onClick={() => void apagar()} disabled={ocupado}>Apagar grupo</button>
          )}
        </div>
      </div>
    </>
  );
}
