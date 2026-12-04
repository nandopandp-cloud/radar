'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArquivoIcone } from '@/components/ArquivoIcone';
import { Avatar } from '@/components/Avatar';
import { useDialogo } from '@/components/Dialogo';
import { ModalMover } from '@/components/ModalMover';
import { ModalSubpastas, type EscolhaDeAcesso } from '@/components/ModalSubpastas';
import { IconeBusca, IconeMais, IconeX } from '@/components/icones';
import type { AcessoUI, NivelAcesso, PastaUI, PessoaPermissoes } from '@/lib/documentos';
import type { Notificar } from '@/lib/tipos';

/** A janela de chaves aberta: para quem, em que pasta e como ela já estava. */
type Ajuste = { pessoa: PessoaPermissoes; entrada: PastaUI; inicial: EscolhaDeAcesso };

/**
 * Tela dos gestores de documentos: quem acessa o quê.
 *
 * Gestores (e a conta de teste) veem todas as pastas. As demais pessoas veem
 * só o que for liberado aqui, no nível escolhido ("ver e baixar" ou "ver e
 * editar"). Uma pasta pode ser liberada inteira ou só em parte: ligando
 * algumas subpastas, a pessoa entra nela e vê apenas essas (ex.: CLIENTES com
 * 3 dos 10 clientes).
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
  const [escolhendoPara, setEscolhendoPara] = useState<PessoaPermissoes | null>(null);
  const [ajuste, setAjuste] = useState<Ajuste | null>(null);

  const porId = useMemo(() => new Map(pastas.map((p) => [p.id, p])), [pastas]);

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

  /** Como a pessoa está hoje numa pasta, para a janela de chaves abrir no estado real. */
  function estadoAtual(p: PessoaPermissoes, entradaId: string): EscolhaDeAcesso {
    const direta = p.acessos.find((a) => a.tipo === 'pasta' && a.alvoId === entradaId);
    if (direta && direta.nivel !== 'passagem') return { tipo: 'inteira', nivel: direta.nivel };
    if (direta?.nivel === 'passagem') {
      const dentro = p.acessos.filter((a) => a.dentroDe === direta.id && a.tipo === 'pasta');
      const nivel = dentro.some((a) => a.nivel === 'editar') ? 'editar' : dentro.length ? 'ver' : 'editar';
      return { tipo: 'subpastas', pastaIds: dentro.map((a) => a.alvoId), nivel };
    }
    return { tipo: 'inteira', nivel: 'editar' };
  }

  function abrirAjuste(p: PessoaPermissoes, entradaId: string) {
    const entrada = porId.get(entradaId);
    if (!entrada) { notificar('Essa pasta não existe mais.', 'erro'); return; }
    setAjuste({ pessoa: p, entrada, inicial: estadoAtual(p, entradaId) });
  }

  async function salvarAjuste(a: Ajuste, escolha: EscolhaDeAcesso) {
    const ok = escolha.tipo === 'inteira'
      ? await chamar('/api/documentos/permissoes', 'POST', {
          usuarioId: a.pessoa.id, pastaId: a.entrada.id, nivel: escolha.nivel,
        })
      : await chamar('/api/documentos/permissoes/subpastas', 'PUT', {
          usuarioId: a.pessoa.id, entradaId: a.entrada.id, pastaIds: escolha.pastaIds, nivel: escolha.nivel,
        });
    if (!ok) return;
    notificar(
      escolha.tipo === 'inteira'
        ? `"${a.entrada.nome}" liberada inteira para ${a.pessoa.nome}.`
        : escolha.pastaIds.length === 0
          ? `${a.pessoa.nome} não vê mais "${a.entrada.nome}".`
          : `${a.pessoa.nome} vê ${escolha.pastaIds.length} ${escolha.pastaIds.length === 1 ? 'subpasta' : 'subpastas'} em "${a.entrada.nome}".`,
      'ok',
    );
    setAjuste(null);
    await carregar();
  }

  async function trocarNivel(acessoId: string, nivel: NivelAcesso) {
    if (await chamar(`/api/documentos/permissoes/${acessoId}`, 'PATCH', { nivel })) await carregar();
  }

  async function retirar(p: PessoaPermissoes, acesso: AcessoUI) {
    const passagem = acesso.nivel === 'passagem';
    const segue = await confirmar({
      titulo: `Retirar o acesso de ${p.nome}?`,
      mensagem: passagem
        ? `${p.nome} deixa de ver "${acesso.nome}" e todas as subpastas liberadas dentro dela.`
        : `${p.nome} deixa de ver "${acesso.nome}" e tudo o que está dentro.`,
      confirmar: 'Retirar acesso',
      tom: 'perigo',
    });
    if (!segue) return;
    if (await chamar(`/api/documentos/permissoes/${acesso.id}`, 'DELETE')) {
      notificar('Acesso retirado.', 'ok');
      await carregar();
    }
  }

  const linhaDePasta = (p: PessoaPermissoes, a: AcessoUI, dentro = false) => {
    const pasta = porId.get(a.alvoId);
    return (
      <li key={a.id} className={`perm-acesso${dentro ? ' perm-acesso-dentro' : ''}`}>
        <ArquivoIcone tipo="pasta" size={14} corPasta={pasta?.cor} emoji={pasta?.emoji} />
        <div className="perm-acesso-nome">
          <div>{a.nome}</div>
          {!dentro && <div className="perm-acesso-caminho" title={a.caminho}>{a.caminho}</div>}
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
        {!dentro && (
          <button className="btn btn-plano btn-pequeno" onClick={() => abrirAjuste(p, a.alvoId)}>
            Só algumas subpastas
          </button>
        )}
        <button
          className="btn-icone"
          onClick={() => retirar(p, a)}
          aria-label={`Retirar acesso a ${a.nome}`}
          title="Retirar acesso"
        >
          <IconeX size={16} />
        </button>
      </li>
    );
  };

  return (
    <div className="perm">
      <div className="perm-topo">
        <div>
          <div className="perm-titulo">Quem acessa o quê</div>
          <p className="perm-sub">
            Gestores veem e editam todas as pastas. As demais pessoas veem só o que for liberado
            aqui: uma pasta inteira ou, com as chaves, só algumas subpastas dela — por exemplo,
            CLIENTES com apenas os clientes de cada pessoa. Para ver quem acessa uma pasta
            específica, abra os detalhes dela na aba Pastas.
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
            const inteiras = p.acessos.filter((a) => a.tipo === 'pasta' && a.nivel !== 'passagem' && !a.dentroDe);
            const passagens = p.acessos.filter((a) => a.tipo === 'pasta' && a.nivel === 'passagem');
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
                    {p.acessos.length === 0 && (
                      <p className="perm-nada">Nenhuma pasta liberada — não vê a área de documentos.</p>
                    )}
                    <ul className="perm-acessos">
                      {passagens.map((e) => {
                        const dentro = p.acessos.filter((a) => a.dentroDe === e.id);
                        const total = filhasDe(e.alvoId).length;
                        const pasta = porId.get(e.alvoId);
                        return (
                          <li key={e.id} className="perm-grupo">
                            <div className="perm-acesso perm-acesso-entrada">
                              <ArquivoIcone tipo="pasta" size={14} corPasta={pasta?.cor} emoji={pasta?.emoji} />
                              <div className="perm-acesso-nome">
                                <div>
                                  {e.nome}{' '}
                                  <span className="perm-parcial">
                                    só {dentro.length} {dentro.length === 1 ? 'subpasta' : 'subpastas'}
                                    {total > 0 ? ` (de ${total})` : ''}
                                  </span>
                                </div>
                                <div className="perm-acesso-caminho" title={e.caminho}>{e.caminho}</div>
                              </div>
                              <button className="btn btn-secundario btn-pequeno" onClick={() => abrirAjuste(p, e.alvoId)}>
                                Ajustar subpastas
                              </button>
                              <button
                                className="btn-icone"
                                onClick={() => retirar(p, e)}
                                aria-label={`Retirar acesso a ${e.nome}`}
                                title="Retirar acesso a esta pasta e às subpastas dela"
                              >
                                <IconeX size={16} />
                              </button>
                            </div>
                            <ul className="perm-acessos perm-subacessos">
                              {dentro.map((a) => linhaDePasta(p, a, true))}
                            </ul>
                          </li>
                        );
                      })}
                      {inteiras.map((a) => linhaDePasta(p, a))}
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
                            onClick={() => retirar(p, a)}
                            aria-label={`Retirar acesso a ${a.nome}`}
                            title="Retirar acesso"
                          >
                            <IconeX size={16} />
                          </button>
                        </li>
                      ))}
                    </ul>
                    <button className="btn btn-secundario btn-pequeno" onClick={() => setEscolhendoPara(p)}>
                      <IconeMais size={15} /> Liberar pasta
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {escolhendoPara && (
        <ModalMover
          nome=""
          ehPasta={false}
          origemId={null}
          bloqueadas={new Set()}
          pastas={pastas}
          filhasDe={filhasDe}
          caminhoDe={caminhoDe}
          aoFechar={() => setEscolhendoPara(null)}
          aoMover={async (destino) => {
            if (!destino) return;
            const pessoa = escolhendoPara;
            setEscolhendoPara(null);
            abrirAjuste(pessoa, destino);
          }}
          escolher={{
            titulo: `Liberar pasta para ${escolhendoPara.nome}`,
            descricao: 'Abra a pasta (por exemplo, CLIENTES) e clique em “Escolher esta pasta”. Em seguida você decide se libera ela inteira ou só algumas subpastas.',
            botao: 'Escolher esta pasta',
          }}
        />
      )}

      {ajuste && (
        <ModalSubpastas
          pessoa={ajuste.pessoa.nome}
          entrada={ajuste.entrada}
          filhasDe={filhasDe}
          caminhoDe={caminhoDe}
          inicial={ajuste.inicial}
          aoFechar={() => setAjuste(null)}
          aoSalvar={(escolha) => salvarAjuste(ajuste, escolha)}
        />
      )}
    </div>
  );
}
