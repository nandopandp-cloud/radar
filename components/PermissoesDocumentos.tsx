'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArquivoIcone } from '@/components/ArquivoIcone';
import { Avatar } from '@/components/Avatar';
import { useDialogo } from '@/components/Dialogo';
import { ModalMover } from '@/components/ModalMover';
import { IconeBusca, IconeMais, IconeX } from '@/components/icones';
import type { NivelAcesso, PastaUI, PessoaPermissoes } from '@/lib/documentos';
import type { Notificar } from '@/lib/tipos';

/**
 * Tela dos gestores de documentos: quem acessa o quê.
 *
 * Gestores (e a conta de teste) veem todas as pastas. As demais pessoas veem
 * só as pastas liberadas aqui — com tudo o que há dentro delas — no nível
 * escolhido: "ver e baixar" ou "ver e editar" o conteúdo.
 */
export function PermissoesDocumentos({
  sessaoId,
  pastas,
  filhasDe,
  caminhoDe,
  notificar,
}: {
  sessaoId: string | null;
  pastas: PastaUI[];
  filhasDe: (id: string | null) => PastaUI[];
  caminhoDe: (id: string | null) => PastaUI[];
  notificar: Notificar;
}) {
  const { confirmar } = useDialogo();
  const [pessoas, setPessoas] = useState<PessoaPermissoes[] | null>(null);
  const [busca, setBusca] = useState('');
  const [soComAcesso, setSoComAcesso] = useState(false);
  const [liberandoPara, setLiberandoPara] = useState<PessoaPermissoes | null>(null);

  const carregar = useCallback(async () => {
    const res = await fetch('/api/documentos/permissoes');
    const dados = await res.json().catch(() => null);
    if (!res.ok || !Array.isArray(dados)) {
      notificar(dados?.erro ?? 'Não foi possível carregar as permissões.', 'erro');
      setPessoas((p) => p ?? []);
      return;
    }
    setPessoas(dados);
  }, [notificar]);

  useEffect(() => { void carregar(); }, [carregar]);

  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return (pessoas ?? []).filter((p) => {
      if (termo && !p.nome.toLowerCase().includes(termo)) return false;
      if (soComAcesso && !p.gestor && !p.contaDeTeste && p.acessos.length === 0) return false;
      return true;
    });
  }, [pessoas, busca, soComAcesso]);

  const totais = useMemo(() => {
    const lista = pessoas ?? [];
    return {
      gestores: lista.filter((p) => p.gestor).length,
      comAcesso: lista.filter((p) => !p.gestor && !p.contaDeTeste && p.acessos.length > 0).length,
      semAcesso: lista.filter((p) => !p.gestor && !p.contaDeTeste && p.acessos.length === 0).length,
    };
  }, [pessoas]);

  async function chamar(url: string, metodo: string, corpo?: unknown) {
    const res = await fetch(url, {
      method: metodo,
      headers: corpo ? { 'content-type': 'application/json' } : undefined,
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    const dados = await res.json().catch(() => null);
    if (!res.ok) {
      notificar(dados?.erro ?? 'Não foi possível salvar.', 'erro');
      return false;
    }
    return true;
  }

  async function alternarGestor(p: PessoaPermissoes) {
    const virar = !p.gestor;
    const segue = await confirmar({
      titulo: virar ? `Tornar ${p.nome} gestor(a) de documentos?` : `Tirar ${p.nome} da gestão de documentos?`,
      mensagem: virar
        ? 'Gestores veem e editam todas as pastas e podem liberar acesso para outras pessoas.'
        : 'A pessoa passa a ver só as pastas liberadas para ela.',
      confirmar: virar ? 'Tornar gestor' : 'Tirar da gestão',
      tom: virar ? 'aviso' : 'perigo',
    });
    if (!segue) return;
    if (await chamar('/api/documentos/permissoes/gestores', 'PUT', { usuarioId: p.id, gestor: virar })) {
      notificar(virar ? `${p.nome} agora é gestor(a) de documentos.` : `${p.nome} não é mais gestor(a).`, 'ok');
      await carregar();
    }
  }

  async function liberar(p: PessoaPermissoes, pastaId: string) {
    if (await chamar('/api/documentos/permissoes', 'POST', { usuarioId: p.id, pastaId, nivel: 'editar' })) {
      const nome = caminhoDe(pastaId).at(-1)?.nome ?? 'a pasta';
      notificar(`"${nome}" liberada para ${p.nome}.`, 'ok');
      setLiberandoPara(null);
      await carregar();
    }
  }

  async function trocarNivel(acessoId: string, nivel: NivelAcesso) {
    if (await chamar(`/api/documentos/permissoes/${acessoId}`, 'PATCH', { nivel })) await carregar();
  }

  async function retirar(p: PessoaPermissoes, acessoId: string, nome: string) {
    const segue = await confirmar({
      titulo: `Retirar o acesso de ${p.nome}?`,
      mensagem: `${p.nome} deixa de ver "${nome}" e tudo o que está dentro.`,
      confirmar: 'Retirar acesso',
      tom: 'perigo',
    });
    if (!segue) return;
    if (await chamar(`/api/documentos/permissoes/${acessoId}`, 'DELETE')) {
      notificar('Acesso retirado.', 'ok');
      await carregar();
    }
  }

  return (
    <div className="perm">
      <div className="perm-topo">
        <div>
          <div className="perm-titulo">Quem acessa o quê</div>
          <p className="perm-sub">
            Gestores veem e editam todas as pastas. As demais pessoas veem só as pastas liberadas
            aqui, com tudo o que há dentro delas. Para ver quem acessa uma pasta específica, abra os
            detalhes dela na aba Pastas.
          </p>
        </div>
        <div className="perm-numeros">
          <span><strong>{totais.gestores}</strong> {totais.gestores === 1 ? 'gestor' : 'gestores'}</span>
          <span><strong>{totais.comAcesso}</strong> com pastas liberadas</span>
          <span><strong>{totais.semAcesso}</strong> sem acesso</span>
        </div>
      </div>

      <div className="perm-filtros">
        <div className="arq-busca arq-busca-lateral">
          <IconeBusca size={15} />
          <input
            className="entrada"
            placeholder="Buscar pessoa…"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
        <label className="perm-filtro-check">
          <input type="checkbox" checked={soComAcesso} onChange={(e) => setSoComAcesso(e.target.checked)} />
          Só quem tem acesso
        </label>
      </div>

      {pessoas === null ? (
        <div className="vazio"><p className="vazio-texto">Carregando…</p></div>
      ) : visiveis.length === 0 ? (
        <div className="vazio"><p className="vazio-texto">Ninguém encontrado.</p></div>
      ) : (
        <ul className="perm-lista">
          {visiveis.map((p) => {
            const tudo = p.gestor || p.contaDeTeste;
            const pastasLiberadas = p.acessos.filter((a) => a.tipo === 'pasta');
            const arquivos = p.acessos.filter((a) => a.tipo === 'documento');
            return (
              <li key={p.id} className="perm-pessoa">
                <div className="perm-pessoa-topo">
                  <Avatar nome={p.nome} avatar={p.avatar} tamanho="sm" />
                  <div className="perm-pessoa-nome">
                    <div>{p.nome}{p.id === sessaoId && <span className="texto-suave"> (você)</span>}</div>
                    {p.equipe && <div className="perm-pessoa-equipe">{p.equipe}</div>}
                  </div>
                  {p.contaDeTeste && !p.gestor && <span className="perm-selo">Conta de teste</span>}
                  <label
                    className="perm-gestor"
                    title={p.id === sessaoId && p.gestor ? 'Outro gestor precisa tirar a sua marcação' : undefined}
                  >
                    <input
                      type="checkbox"
                      checked={p.gestor}
                      onChange={() => alternarGestor(p)}
                      disabled={p.id === sessaoId && p.gestor}
                    />
                    Gestor de documentos
                  </label>
                </div>

                {tudo ? (
                  <p className="perm-tudo">Vê e edita todas as pastas.</p>
                ) : (
                  <>
                    {pastasLiberadas.length === 0 && arquivos.length === 0 && (
                      <p className="perm-nada">Nenhuma pasta liberada — não vê a área de documentos.</p>
                    )}
                    <ul className="perm-acessos">
                      {pastasLiberadas.map((a) => {
                        const pasta = pastas.find((x) => x.id === a.alvoId);
                        return (
                          <li key={a.id} className="perm-acesso">
                            <ArquivoIcone tipo="pasta" size={14} corPasta={pasta?.cor} emoji={pasta?.emoji} />
                            <div className="perm-acesso-nome">
                              <div>{a.nome}</div>
                              <div className="perm-acesso-caminho" title={a.caminho}>{a.caminho}</div>
                            </div>
                            <select
                              className="entrada perm-nivel"
                              value={a.nivel}
                              onChange={(e) => trocarNivel(a.id, e.target.value as NivelAcesso)}
                              aria-label={`Nível de acesso a ${a.nome}`}
                            >
                              <option value="editar">Ver e editar</option>
                              <option value="ver">Só ver e baixar</option>
                            </select>
                            <button
                              className="btn-icone"
                              onClick={() => retirar(p, a.id, a.nome)}
                              aria-label={`Retirar acesso a ${a.nome}`}
                              title="Retirar acesso"
                            >
                              <IconeX size={16} />
                            </button>
                          </li>
                        );
                      })}
                      {arquivos.map((a) => (
                        <li key={a.id} className="perm-acesso">
                          <ArquivoIcone tipo="outro" size={14} />
                          <div className="perm-acesso-nome">
                            <div>{a.nome}</div>
                            <div className="perm-acesso-caminho" title={a.caminho}>
                              Arquivo compartilhado · {a.caminho}
                            </div>
                          </div>
                          <span className="perm-nivel-fixo">Só ver</span>
                          <button
                            className="btn-icone"
                            onClick={() => retirar(p, a.id, a.nome)}
                            aria-label={`Retirar acesso a ${a.nome}`}
                            title="Retirar acesso"
                          >
                            <IconeX size={16} />
                          </button>
                        </li>
                      ))}
                    </ul>
                    <button className="btn btn-secundario btn-pequeno" onClick={() => setLiberandoPara(p)}>
                      <IconeMais size={15} /> Liberar pasta
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {liberandoPara && (
        <ModalMover
          nome=""
          ehPasta={false}
          origemId={null}
          bloqueadas={new Set(liberandoPara.acessos.flatMap((a) => (a.tipo === 'pasta' ? [a.alvoId] : [])))}
          pastas={pastas}
          filhasDe={filhasDe}
          caminhoDe={caminhoDe}
          aoFechar={() => setLiberandoPara(null)}
          aoMover={async (destino) => { if (destino) await liberar(liberandoPara, destino); }}
          escolher={{
            titulo: `Liberar pasta para ${liberandoPara.nome}`,
            descricao: 'Abra a pasta e clique em “Liberar esta pasta”. A pessoa verá ela e tudo o que há dentro, e não verá nada acima dela.',
            botao: 'Liberar esta pasta',
          }}
        />
      )}
    </div>
  );
}
