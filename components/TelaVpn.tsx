'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Avatar } from '@/components/Avatar';
import { useDialogo } from '@/components/Dialogo';
import { MenuAcoes } from '@/components/MenuAcoes';
import { IconeAlerta, IconeCheck, IconeCopiar, IconeEscudo, IconeMais, IconeRelogio, IconeX } from '@/components/icones';
import { CATEGORIAS_VPN } from '@/lib/vpn-categorias';
import {
  rotuloDoEvento, type ColaboradorVpnUI, type EventoVpnUI, type MaquinaVpnUI, type PainelVpnUI, type PedidoVpnUI,
  type PerfilVpnUI, type RegraVpnUI,
} from '@/lib/vpn';
import type { Notificar } from '@/lib/tipos';

/**
 * Radar VPN — o módulo do André. Daqui ele instala o agente em máquinas
 * novas, escolhe o perfil de acesso de cada colaborador, libera ou bloqueia
 * sites, responde aos pedidos (site e mais tempo), vê os alertas e o registro
 * de uso. O agente do Windows busca as regras a cada minuto.
 */

type Aba = 'geral' | 'pessoas' | 'perfis' | 'uso' | 'horario';
const ABAS: { id: Aba; rotulo: string }[] = [
  { id: 'geral', rotulo: 'Visão geral' },
  { id: 'pessoas', rotulo: 'Colaboradores' },
  { id: 'perfis', rotulo: 'Perfis e sites' },
  { id: 'uso', rotulo: 'Registro de uso' },
  { id: 'horario', rotulo: 'Horário' },
];

/** O painel se atualiza sozinho enquanto está aberto (máquinas online, pedidos novos). */
const ATUALIZAR_A_CADA_MS = 120_000;

const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const diaHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', {
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo',
});
const hojeISO = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const primeiroNome = (n: string) => n.split(' ')[0];

function haQuanto(iso: string | null): string {
  if (!iso) return 'nunca';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  return diaHora(iso);
}

async function chamar(url: string, metodo: string, corpo?: unknown): Promise<{ ok: boolean; dados: Record<string, unknown> | null }> {
  const r = await fetch(url, {
    method: metodo,
    headers: corpo === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  }).catch(() => null);
  const dados = r ? await r.json().catch(() => null) : null;
  return { ok: Boolean(r?.ok), dados };
}

export function TelaVpn({ notificar, aoMudarResumo }: { notificar: Notificar; aoMudarResumo?: () => void }) {
  const [aba, setAba] = useState<Aba>('geral');
  const [painel, setPainel] = useState<PainelVpnUI | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [instalando, setInstalando] = useState(false);

  const carregar = useCallback(async () => {
    const r = await chamar('/api/vpn/painel', 'GET');
    if (!r.ok) { setErro(String(r.dados?.erro ?? 'Não foi possível carregar o módulo VPN.')); return; }
    setErro(null);
    setPainel(r.dados as unknown as PainelVpnUI);
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') void carregar(); }, ATUALIZAR_A_CADA_MS);
    return () => clearInterval(t);
  }, [carregar]);

  /** Depois de qualquer ação: recarrega o painel e o selo da barra lateral. */
  const depois = useCallback(async (mensagem?: string) => {
    await carregar();
    aoMudarResumo?.();
    if (mensagem) notificar(mensagem, 'ok');
  }, [carregar, aoMudarResumo, notificar]);

  const pendentes = painel?.pedidos.filter((p) => p.status === 'pendente') ?? [];
  const alertasNovos = painel?.alertas.filter((a) => !a.vistoEm) ?? [];

  return (
    <>
      <div className="vpn-cabecalho">
        <div>
          <h1 className="saudacao"><IconeEscudo size={26} /> Radar VPN</h1>
          <p className="saudacao-sub">Acesso à internet, horário e uso das máquinas da equipe.</p>
        </div>
        <button className="btn btn-primario" onClick={() => setInstalando(true)} disabled={!painel}>
          <IconeMais size={18} /> Instalar em uma máquina
        </button>
      </div>

      <div className="vpn-abas" role="tablist">
        {ABAS.map((a) => (
          <button
            key={a.id} role="tab" aria-selected={aba === a.id} className={`vpn-aba${aba === a.id ? ' ativa' : ''}`}
            onClick={() => setAba(a.id)}
          >
            {a.rotulo}
            {a.id === 'geral' && pendentes.length + alertasNovos.length > 0 && (
              <span className="vpn-aba-conta">{pendentes.length + alertasNovos.length}</span>
            )}
          </button>
        ))}
      </div>

      {erro ? (
        <div className="cartao"><div className="vazio">{erro}</div></div>
      ) : !painel ? (
        <div className="cartao"><div className="vazio"><span className="girando">⏳</span> Carregando…</div></div>
      ) : aba === 'geral' ? (
        <VisaoGeral painel={painel} notificar={notificar} depois={depois} aoInstalar={() => setInstalando(true)} />
      ) : aba === 'pessoas' ? (
        <Colaboradores painel={painel} notificar={notificar} depois={depois} />
      ) : aba === 'perfis' ? (
        <PerfisESites painel={painel} notificar={notificar} depois={depois} />
      ) : aba === 'uso' ? (
        <RegistroDeUso painel={painel} />
      ) : (
        <Horario painel={painel} notificar={notificar} depois={depois} />
      )}

      {instalando && painel && (
        <ModalInstalar colaboradores={painel.colaboradores} notificar={notificar} aoFechar={() => { setInstalando(false); void carregar(); }} />
      )}
    </>
  );
}

type PropsSecao = { painel: PainelVpnUI; notificar: Notificar; depois: (m?: string) => Promise<void> };

/* ── Visão geral ────────────────────────────────────────────────────── */

function VisaoGeral({ painel, notificar, depois, aoInstalar }: PropsSecao & { aoInstalar: () => void }) {
  const { confirmar } = useDialogo();
  const pendentes = painel.pedidos.filter((p) => p.status === 'pendente');
  const respondidos = painel.pedidos.filter((p) => p.status !== 'pendente').slice(0, 8);
  const alertasNovos = painel.alertas.filter((a) => !a.vistoEm);
  const online = painel.maquinas.filter((m) => m.situacao === 'online').length;
  const semSinal = painel.maquinas.filter((m) => m.ativa && m.situacao === 'sem_sinal');

  async function responder(p: PedidoVpnUI, decisao: 'aprovar' | 'recusar', escopo?: 'perfil' | 'todos') {
    const r = await chamar(`/api/vpn/pedidos/${p.id}`, 'POST', { decisao, escopo });
    if (!r.ok) { notificar(String(r.dados?.erro ?? 'Não foi possível responder.'), 'erro'); return; }
    await depois(decisao === 'recusar' ? 'Pedido recusado.'
      : p.tipo === 'site' ? `${p.dominio} liberado${escopo === 'todos' ? ' para todos' : ''}.`
        : `${primeiroNome(p.usuarioNome)} ganhou mais ${p.minutos} min.`);
  }

  async function marcarVistos(ids?: string[]) {
    const r = await chamar('/api/vpn/alertas', 'POST', ids ? { ids } : { todos: true });
    if (r.ok) await depois();
  }

  async function acaoMaquina(m: MaquinaVpnUI, acao: 'desativar' | 'reativar' | 'remover') {
    if (acao === 'remover') {
      const ok = await confirmar({
        titulo: `Remover ${m.nome}?`, tom: 'perigo', confirmar: 'Remover',
        mensagem: 'A máquina some do painel com todo o histórico dela. Se o Radar VPN ainda estiver instalado nela, ele deixa de receber regras.',
      });
      if (!ok) return;
      const r = await chamar(`/api/vpn/maquinas/${m.id}`, 'DELETE');
      if (r.ok) await depois('Máquina removida.');
      return;
    }
    const r = await chamar(`/api/vpn/maquinas/${m.id}`, 'PATCH', { ativa: acao === 'reativar' });
    if (r.ok) await depois(acao === 'reativar' ? 'Máquina reativada.' : 'Máquina desativada.');
  }

  return (
    <div className="vpn-geral">
      <div className="vpn-numeros">
        <div className="vpn-numero"><span className="vpn-numero-valor">{online}<small>/{painel.maquinas.filter((m) => m.ativa).length}</small></span><span className="vpn-numero-rotulo">máquinas ligadas agora</span></div>
        <div className={`vpn-numero${pendentes.length ? ' destaque' : ''}`}><span className="vpn-numero-valor">{pendentes.length}</span><span className="vpn-numero-rotulo">pedidos esperando você</span></div>
        <div className={`vpn-numero${alertasNovos.length ? ' alerta' : ''}`}><span className="vpn-numero-valor">{alertasNovos.length}</span><span className="vpn-numero-rotulo">alertas não vistos</span></div>
        <div className="vpn-numero"><span className="vpn-numero-valor">{painel.config.fim}</span><span className="vpn-numero-rotulo">desligamento diário</span></div>
      </div>

      {(alertasNovos.length > 0 || semSinal.length > 0) && (
        <div className="cartao vpn-alertas">
          <div className="cartao-cabecalho com-linha">
            <div><div className="cartao-titulo"><IconeAlerta size={18} /> Alertas</div><div className="cartao-desc">Coisas que pedem a sua atenção.</div></div>
            {alertasNovos.length > 1 && <button className="btn btn-secundario btn-pequeno" onClick={() => void marcarVistos()}>Marcar todos como vistos</button>}
          </div>
          <ul className="vpn-lista">
            {semSinal.map((m) => (
              <li key={`sem-${m.id}`} className="vpn-alerta">
                <span className="vpn-alerta-icone">📡</span>
                <span className="vpn-alerta-texto">
                  <strong>{m.nome}</strong> ({primeiroNome(m.usuarioNome)}) parou de dar sinal {haQuanto(m.ultimoSinal)} sem ter desligado.
                  <small>Pode ser falta de internet, queda de energia — ou alguém tentando desligar o Radar VPN.</small>
                </span>
              </li>
            ))}
            {alertasNovos.map((a) => (
              <li key={a.id} className="vpn-alerta">
                <span className="vpn-alerta-icone">⚠️</span>
                <span className="vpn-alerta-texto">
                  <strong>{primeiroNome(a.usuarioNome)}</strong> · {rotuloDoEvento(a.tipo)}
                  <small>{a.maquinaNome} · {diaHora(a.em)}{detalheDoAlerta(a)}</small>
                </span>
                <button className="btn-icone" onClick={() => void marcarVistos([a.id])} title="Marcar como visto" aria-label="Marcar como visto"><IconeCheck size={17} /></button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="cartao">
        <div className="cartao-cabecalho com-linha">
          <div><div className="cartao-titulo">Pedidos</div><div className="cartao-desc">Sites que pediram para liberar e pedidos de mais tempo.</div></div>
        </div>
        {pendentes.length === 0 ? (
          <div className="vazio vpn-vazio">Nenhum pedido esperando resposta.</div>
        ) : (
          <ul className="vpn-lista">
            {pendentes.map((p) => (
              <li key={p.id} className="vpn-pedido">
                <span className="vpn-pedido-icone">{p.tipo === 'site' ? '🌐' : '⏰'}</span>
                <span className="vpn-pedido-texto">
                  <strong>{primeiroNome(p.usuarioNome)}</strong> pediu {p.tipo === 'site' ? <>acesso a <code>{p.dominio}</code></> : <>mais <strong>{p.minutos} min</strong> antes do desligamento</>}
                  <small>{p.maquinaNome} · {haQuanto(p.criadoEm)}{p.motivo ? ` · “${p.motivo}”` : ''}</small>
                </span>
                <span className="vpn-pedido-acoes">
                  {p.tipo === 'site' ? (
                    <>
                      <button className="btn btn-primario btn-pequeno" onClick={() => void responder(p, 'aprovar', 'perfil')} title="Libera para o perfil desta pessoa">Liberar</button>
                      <button className="btn btn-secundario btn-pequeno" onClick={() => void responder(p, 'aprovar', 'todos')}>Liberar para todos</button>
                    </>
                  ) : (
                    <button className="btn btn-primario btn-pequeno" onClick={() => void responder(p, 'aprovar')}>Liberar</button>
                  )}
                  <button className="btn btn-secundario btn-pequeno" onClick={() => void responder(p, 'recusar')}>Recusar</button>
                </span>
              </li>
            ))}
          </ul>
        )}
        {respondidos.length > 0 && (
          <details className="vpn-respondidos">
            <summary>Respondidos nos últimos 7 dias ({respondidos.length})</summary>
            <ul className="vpn-lista">
              {respondidos.map((p) => (
                <li key={p.id} className="vpn-pedido respondido">
                  <span className="vpn-pedido-icone">{p.status === 'aprovado' ? '✅' : '⛔'}</span>
                  <span className="vpn-pedido-texto">
                    {primeiroNome(p.usuarioNome)} · {p.tipo === 'site' ? p.dominio : `+${p.minutos} min`}
                    <small>{p.status === 'aprovado' ? 'Aprovado' : 'Recusado'} por {p.respondidoPorNome} · {p.respondidoEm ? diaHora(p.respondidoEm) : ''}</small>
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      <div className="cartao">
        <div className="cartao-cabecalho com-linha">
          <div><div className="cartao-titulo">Máquinas</div><div className="cartao-desc">Computadores com o Radar VPN instalado.</div></div>
        </div>
        {painel.maquinas.length === 0 ? (
          <div className="vazio vpn-vazio">
            Nenhuma máquina ainda.{' '}
            <button className="btn-link" onClick={aoInstalar}>Instalar o Radar VPN na primeira</button>
          </div>
        ) : (
          <div className="vpn-maquinas">
            {painel.maquinas.map((m) => (
              <div key={m.id} className={`vpn-maquina ${m.ativa ? m.situacao : 'inativa'}`}>
                <div className="vpn-maquina-topo">
                  <span className="vpn-maquina-ponto" aria-hidden />
                  <strong className="vpn-maquina-nome">{m.nome}</strong>
                  <MenuAcoes
                    rotulo={`Ações de ${m.nome}`}
                    acoes={[
                      m.ativa
                        ? { rotulo: 'Desativar (deixa de receber regras)', aoEscolher: () => void acaoMaquina(m, 'desativar') }
                        : { rotulo: 'Reativar', aoEscolher: () => void acaoMaquina(m, 'reativar') },
                      { rotulo: 'Remover do painel', perigo: true, separar: true, aoEscolher: () => void acaoMaquina(m, 'remover') },
                    ]}
                  />
                </div>
                <div className="vpn-maquina-dono">{m.usuarioNome}</div>
                <div className="vpn-maquina-info">
                  {!m.ativa ? 'Desativada'
                    : m.situacao === 'online' ? 'Ligada agora'
                      : m.situacao === 'sem_sinal' ? `Sem sinal ${haQuanto(m.ultimoSinal)}`
                        : `Desligada · último sinal ${haQuanto(m.ultimoSinal)}`}
                </div>
                {m.ultimoEvento && <div className="vpn-maquina-evento">{rotuloDoEvento(m.ultimoEvento.tipo)} · {diaHora(m.ultimoEvento.em)}</div>}
                <div className="vpn-maquina-versao">{m.windows ?? 'Windows'} · Radar VPN {m.versaoAgente ?? '—'}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function detalheDoAlerta(a: EventoVpnUI): string {
  const d = a.detalhe;
  if (!d) return '';
  if (typeof d.descricao === 'string') return ` · ${d.descricao}`;
  if (typeof d.programa === 'string') return ` · ${d.programa}`;
  return '';
}

/* ── Colaboradores ──────────────────────────────────────────────────── */

function Colaboradores({ painel, notificar, depois }: PropsSecao) {
  const { pedirTexto, confirmar } = useDialogo();
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [perfilEmMassa, setPerfilEmMassa] = useState('');
  const perfilDe = (id: string | null) => painel.perfis.find((p) => p.id === id);

  async function trocarPerfil(usuarioIds: string[], perfilId: string) {
    const r = await chamar('/api/vpn/colaboradores', 'PATCH', { usuarioIds, perfilId });
    if (!r.ok) { notificar(String(r.dados?.erro ?? 'Não foi possível trocar o perfil.'), 'erro'); return; }
    setMarcados(new Set());
    await depois(`Perfil "${perfilDe(perfilId)?.nome}" aplicado a ${usuarioIds.length === 1 ? '1 pessoa' : `${usuarioIds.length} pessoas`}.`);
  }

  async function liberarHorario(c: ColaboradorVpnUI) {
    const sugestao = (() => {
      const [h, m] = painel.config.fim.split(':').map(Number);
      const t = h * 60 + m + 60;
      return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    })();
    const valor = await pedirTexto({
      titulo: `Liberar ${primeiroNome(c.nome)} até que horas?`,
      mensagem: 'Hoje, horário de Brasília. Até lá a máquina não desliga no fim do expediente.',
      rotulo: 'Horário (HH:MM)',
      valorInicial: sugestao,
      confirmar: 'Liberar',
    });
    if (!valor) return;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(valor.trim())) { notificar('Use o formato 19:30.', 'erro'); return; }
    let ate = new Date(`${hojeISO()}T${valor.trim()}:00-03:00`);
    if (ate.getTime() <= Date.now()) ate = new Date(ate.getTime() + 86400_000);
    const r = await chamar('/api/vpn/liberacoes', 'POST', { usuarioId: c.id, ate: ate.toISOString() });
    if (!r.ok) { notificar(String(r.dados?.erro ?? 'Não foi possível liberar.'), 'erro'); return; }
    await depois(`${primeiroNome(c.nome)} liberado até ${hora(ate.toISOString())}.`);
  }

  async function encerrarLiberacao(c: ColaboradorVpnUI) {
    const ok = await confirmar({
      titulo: `Encerrar a liberação de ${primeiroNome(c.nome)}?`, tom: 'aviso', confirmar: 'Encerrar',
      mensagem: 'Se já passou do horário, a máquina desliga em poucos segundos (com aviso na tela).',
    });
    if (!ok) return;
    const r = await chamar(`/api/vpn/liberacoes?usuarioId=${encodeURIComponent(c.id)}`, 'DELETE');
    if (r.ok) await depois('Liberação encerrada.');
  }

  const todos = painel.colaboradores.map((c) => c.id);
  return (
    <div className="cartao">
      <div className="cartao-cabecalho com-linha">
        <div><div className="cartao-titulo">Colaboradores</div><div className="cartao-desc">O perfil define o que cada pessoa acessa. Marque várias para trocar de uma vez.</div></div>
      </div>
      <div className="vpn-massa">
        <label className="vpn-check">
          <input
            type="checkbox"
            checked={marcados.size > 0 && marcados.size === todos.length}
            onChange={(e) => setMarcados(e.target.checked ? new Set(todos) : new Set())}
          />
          Todos
        </label>
        <select className="selecao" value={perfilEmMassa} onChange={(e) => setPerfilEmMassa(e.target.value)} aria-label="Perfil para os marcados">
          <option value="">Escolha um perfil…</option>
          {painel.perfis.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
        </select>
        <button
          className="btn btn-primario btn-pequeno"
          disabled={marcados.size === 0 || !perfilEmMassa}
          onClick={() => void trocarPerfil([...marcados], perfilEmMassa)}
        >
          Aplicar a {marcados.size || 'nenhum'}
        </button>
      </div>
      <ul className="vpn-lista">
        {painel.colaboradores.map((c) => (
          <li key={c.id} className="vpn-pessoa">
            <input
              type="checkbox" aria-label={`Marcar ${c.nome}`} checked={marcados.has(c.id)}
              onChange={(e) => setMarcados((s) => { const n = new Set(s); if (e.target.checked) n.add(c.id); else n.delete(c.id); return n; })}
            />
            <Avatar nome={c.nome} avatar={c.avatar} tamanho="sm" />
            <span className="vpn-pessoa-texto">
              <strong>{c.nome}</strong>
              <small>
                {c.maquinas === 0 ? 'Sem máquina instalada' : c.maquinas === 1 ? '1 máquina' : `${c.maquinas} máquinas`}
                {c.liberadoAte && <> · <span className="vpn-liberado">liberado até {hora(c.liberadoAte)}</span></>}
              </small>
            </span>
            <select className="selecao vpn-pessoa-perfil" value={c.perfilId ?? ''} onChange={(e) => void trocarPerfil([c.id], e.target.value)} aria-label={`Perfil de ${c.nome}`}>
              {painel.perfis.map((p) => <option key={p.id} value={p.id}>{p.nome}{p.padrao && p.nome.toLowerCase() !== 'padrão' ? ' (padrão)' : ''}</option>)}
            </select>
            {c.liberadoAte ? (
              <button className="btn btn-secundario btn-pequeno" onClick={() => void encerrarLiberacao(c)}>Encerrar liberação</button>
            ) : (
              <button className="btn btn-secundario btn-pequeno" onClick={() => void liberarHorario(c)}><IconeRelogio size={14} /> Mais tempo</button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ── Perfis e sites ─────────────────────────────────────────────────── */

function PerfisESites({ painel, notificar, depois }: PropsSecao) {
  const { pedirTexto, confirmar } = useDialogo();
  const [perfilId, setPerfilId] = useState(painel.perfis.find((p) => p.padrao)?.id ?? painel.perfis[0]?.id ?? '');
  const perfil = painel.perfis.find((p) => p.id === perfilId) ?? painel.perfis[0];
  const [novoSite, setNovoSite] = useState('');
  const [acaoNova, setAcaoNova] = useState<'bloquear' | 'liberar'>('liberar');
  const [escopoNovo, setEscopoNovo] = useState<'perfil' | 'todos'>('perfil');
  const [salvando, setSalvando] = useState(false);

  async function alternarCategoria(p: PerfilVpnUI, id: string) {
    const categorias = p.categorias.includes(id) ? p.categorias.filter((c) => c !== id) : [...p.categorias, id];
    const r = await chamar(`/api/vpn/perfis/${p.id}`, 'PATCH', { categorias });
    if (!r.ok) { notificar(String(r.dados?.erro ?? 'Não foi possível salvar.'), 'erro'); return; }
    await depois();
  }

  async function novoPerfil() {
    const nome = await pedirTexto({ titulo: 'Novo perfil de acesso', rotulo: 'Nome', mensagem: 'Começa com tudo bloqueado; depois libere as categorias que quiser.', confirmar: 'Criar' });
    if (!nome?.trim()) return;
    const r = await chamar('/api/vpn/perfis', 'POST', { nome });
    if (!r.ok) { notificar(String(r.dados?.erro ?? 'Não foi possível criar.'), 'erro'); return; }
    setPerfilId(String(r.dados?.id));
    await depois('Perfil criado.');
  }

  async function acaoPerfil(p: PerfilVpnUI, acao: 'renomear' | 'padrao' | 'apagar') {
    if (acao === 'renomear') {
      const nome = await pedirTexto({ titulo: 'Renomear perfil', rotulo: 'Nome', valorInicial: p.nome, confirmar: 'Salvar' });
      if (!nome?.trim()) return;
      const r = await chamar(`/api/vpn/perfis/${p.id}`, 'PATCH', { nome });
      if (r.ok) await depois();
    } else if (acao === 'padrao') {
      const r = await chamar(`/api/vpn/perfis/${p.id}`, 'PATCH', { padrao: true });
      if (r.ok) await depois(`"${p.nome}" agora é o perfil padrão.`);
    } else {
      const ok = await confirmar({ titulo: `Apagar o perfil "${p.nome}"?`, tom: 'perigo', confirmar: 'Apagar', mensagem: 'Quem estava nele passa para o perfil padrão.' });
      if (!ok) return;
      const r = await chamar(`/api/vpn/perfis/${p.id}`, 'DELETE');
      if (!r.ok) { notificar(String(r.dados?.erro ?? 'Não foi possível apagar.'), 'erro'); return; }
      setPerfilId(painel.perfis.find((x) => x.padrao)?.id ?? '');
      await depois('Perfil apagado.');
    }
  }

  async function adicionarRegra(e: React.FormEvent) {
    e.preventDefault();
    if (!novoSite.trim() || !perfil) return;
    setSalvando(true);
    const r = await chamar('/api/vpn/regras', 'POST', { dominio: novoSite, acao: acaoNova, perfilId: escopoNovo === 'todos' ? null : perfil.id });
    setSalvando(false);
    if (!r.ok) { notificar(String(r.dados?.erro ?? 'Não foi possível salvar.'), 'erro'); return; }
    setNovoSite('');
    await depois(`${String(r.dados?.dominio)} ${acaoNova === 'liberar' ? 'liberado' : 'bloqueado'}${escopoNovo === 'todos' ? ' para todos' : ` no perfil ${perfil.nome}`}.`);
  }

  async function tirarRegra(r: RegraVpnUI) {
    const resp = await chamar(`/api/vpn/regras/${r.id}`, 'DELETE');
    if (resp.ok) await depois(`Regra de ${r.dominio} removida.`);
  }

  if (!perfil) return <div className="cartao"><div className="vazio">Nenhum perfil.</div></div>;
  const regrasDoPerfil = painel.regras.filter((r) => r.perfilId === perfil.id);
  const regrasGerais = painel.regras.filter((r) => r.perfilId === null);

  return (
    <div className="vpn-perfis">
      <div className="vpn-perfis-seletor">
        {painel.perfis.map((p) => (
          <button key={p.id} className={`vpn-perfil-chip${p.id === perfil.id ? ' ativo' : ''}`} onClick={() => setPerfilId(p.id)}>
            {p.nome}{p.padrao && <span className="selo selo-neutro">padrão</span>}
            <small>{p.pessoas === 1 ? '1 pessoa' : `${p.pessoas} pessoas`}</small>
          </button>
        ))}
        <button className="vpn-perfil-chip novo" onClick={() => void novoPerfil()}><IconeMais size={15} /> Novo perfil</button>
      </div>

      <div className="cartao">
        <div className="cartao-cabecalho com-linha">
          <div>
            <div className="cartao-titulo">Categorias bloqueadas · {perfil.nome}</div>
            <div className="cartao-desc">{perfil.descricao ?? 'Cada categoria reúne milhares de sites, atualizados todo dia — sem cadastrar um a um.'}</div>
          </div>
          <MenuAcoes
            rotulo={`Ações do perfil ${perfil.nome}`}
            acoes={[
              { rotulo: 'Renomear', aoEscolher: () => void acaoPerfil(perfil, 'renomear') },
              ...(perfil.padrao ? [] : [
                { rotulo: 'Tornar o perfil padrão', aoEscolher: () => void acaoPerfil(perfil, 'padrao') },
                { rotulo: 'Apagar perfil', perigo: true, separar: true, aoEscolher: () => void acaoPerfil(perfil, 'apagar') },
              ]),
            ]}
          />
        </div>
        <div className="vpn-categorias">
          {CATEGORIAS_VPN.map((c) => {
            const bloqueada = perfil.categorias.includes(c.id);
            return (
              <label key={c.id} className={`vpn-categoria${bloqueada ? ' bloqueada' : ''}`}>
                <span className="vpn-categoria-icone">{c.icone}</span>
                <span className="vpn-categoria-texto">
                  <strong>{c.nome}</strong>
                  <small>{c.descricao}</small>
                </span>
                <span className="vpn-chave">
                  <input type="checkbox" checked={bloqueada} onChange={() => void alternarCategoria(perfil, c.id)} aria-label={`Bloquear ${c.nome}`} />
                  <span className="vpn-chave-trilho" aria-hidden />
                  <span className="vpn-chave-rotulo">{bloqueada ? 'Bloqueado' : 'Liberado'}</span>
                </span>
              </label>
            );
          })}
        </div>
      </div>

      <div className="cartao">
        <div className="cartao-cabecalho com-linha">
          <div><div className="cartao-titulo">Exceções por site</div><div className="cartao-desc">Vencem as categorias. Vale para o site e todos os endereços dentro dele.</div></div>
        </div>
        <form className="vpn-nova-regra" onSubmit={(e) => void adicionarRegra(e)}>
          <input className="entrada" placeholder="exemplo.com.br" value={novoSite} onChange={(e) => setNovoSite(e.target.value)} aria-label="Site" />
          <select className="selecao" value={acaoNova} onChange={(e) => setAcaoNova(e.target.value as 'liberar' | 'bloquear')} aria-label="Ação">
            <option value="liberar">Liberar</option>
            <option value="bloquear">Bloquear</option>
          </select>
          <select className="selecao" value={escopoNovo} onChange={(e) => setEscopoNovo(e.target.value as 'perfil' | 'todos')} aria-label="Para quem">
            <option value="perfil">No perfil {perfil.nome}</option>
            <option value="todos">Para todos os perfis</option>
          </select>
          <button className="btn btn-primario" disabled={salvando || !novoSite.trim()}>Adicionar</button>
        </form>
        <ListaRegras titulo={`Só no perfil ${perfil.nome}`} regras={regrasDoPerfil} aoTirar={tirarRegra} />
        <ListaRegras titulo="Para todos os perfis" regras={regrasGerais} aoTirar={tirarRegra} />
      </div>
    </div>
  );
}

function ListaRegras({ titulo, regras, aoTirar }: { titulo: string; regras: RegraVpnUI[]; aoTirar: (r: RegraVpnUI) => void }) {
  const [filtro, setFiltro] = useState('');
  const visiveis = regras.filter((r) => r.dominio.includes(filtro.trim().toLowerCase()));
  return (
    <div className="vpn-regras">
      <div className="vpn-regras-topo">
        <span className="vpn-regras-titulo">{titulo} <small>({regras.length})</small></span>
        {regras.length > 8 && <input className="entrada vpn-regras-filtro" placeholder="Filtrar…" value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar sites" />}
      </div>
      {regras.length === 0 ? (
        <div className="vpn-regras-vazio">Nenhuma exceção.</div>
      ) : (
        <div className="vpn-regras-lista">
          {visiveis.map((r) => (
            <span key={r.id} className={`vpn-regra ${r.acao}`} title={`${r.observacao ?? ''}${r.observacao ? ' · ' : ''}por ${r.criadoPorNome}`}>
              {r.acao === 'liberar' ? '✓' : '⛔'} {r.dominio}
              <button onClick={() => aoTirar(r)} aria-label={`Tirar a regra de ${r.dominio}`}><IconeX size={12} /></button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Registro de uso ────────────────────────────────────────────────── */

/** O que liga e o que desliga o "em uso" na linha do tempo. */
const COMECA = new Set(['ligou', 'entrou', 'desbloqueou', 'retomou', 'agente_iniciado']);
const PARA = new Set(['bloqueou', 'saiu', 'suspendeu', 'desligou', 'desligamento_programado', 'religou_fora_do_horario', 'desligou_inesperado']);
const ESCALA_INICIO = 6 * 60;
const ESCALA_FIM = 21 * 60;

type Resumo = { usuarioId: string; nome: string; eventos: EventoVpnUI[]; trechos: [number, number][]; minutos: number; primeiro: string | null; ultimo: string | null };

/** Minutos do dia (Brasília) de um instante. */
const minutosDoDia = (iso: string) => {
  const d = new Date(new Date(iso).getTime() - 3 * 3600_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60;
};

function resumir(eventos: EventoVpnUI[], dia: string): Resumo[] {
  const porPessoa = new Map<string, EventoVpnUI[]>();
  for (const e of eventos) porPessoa.set(e.usuarioId, [...(porPessoa.get(e.usuarioId) ?? []), e]);
  const ehHoje = dia === hojeISO();
  const agoraMin = minutosDoDia(new Date().toISOString());
  return [...porPessoa.values()].map((lista) => {
    const trechos: [number, number][] = [];
    let desde: number | null = null;
    for (const e of lista) {
      const m = minutosDoDia(e.em);
      if (COMECA.has(e.tipo) && desde === null) desde = m;
      else if (PARA.has(e.tipo) && desde !== null) { trechos.push([desde, m]); desde = null; }
    }
    if (desde !== null) trechos.push([desde, ehHoje ? agoraMin : Math.max(desde, minutosDoDia(lista[lista.length - 1].em))]);
    const minutos = trechos.reduce((s, [a, b]) => s + Math.max(0, b - a), 0);
    return {
      usuarioId: lista[0].usuarioId, nome: lista[0].usuarioNome, eventos: lista, trechos, minutos,
      primeiro: lista.find((e) => COMECA.has(e.tipo))?.em ?? null,
      ultimo: [...lista].reverse().find((e) => PARA.has(e.tipo))?.em ?? null,
    };
  }).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

const duracao = (min: number) => `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')} min`;

function RegistroDeUso({ painel }: { painel: PainelVpnUI }) {
  const [dia, setDia] = useState(hojeISO());
  const [pessoa, setPessoa] = useState('');
  const [eventos, setEventos] = useState<EventoVpnUI[] | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setEventos(null);
    const p = new URLSearchParams({ de: dia, ate: dia, ...(pessoa ? { usuarioId: pessoa } : {}) });
    void chamar(`/api/vpn/eventos?${p}`, 'GET').then((r) => { if (vivo) setEventos(r.ok && Array.isArray(r.dados) ? (r.dados as unknown as EventoVpnUI[]) : []); });
    return () => { vivo = false; };
  }, [dia, pessoa]);

  const resumos = useMemo(() => (eventos ? resumir(eventos, dia) : []), [eventos, dia]);
  const marcas = [6, 8, 10, 12, 14, 16, 18, 20];
  const pos = (m: number) => `${Math.min(100, Math.max(0, ((m - ESCALA_INICIO) / (ESCALA_FIM - ESCALA_INICIO)) * 100))}%`;
  const [fh, fm] = painel.config.fim.split(':').map(Number);

  return (
    <div className="cartao">
      <div className="cartao-cabecalho com-linha">
        <div><div className="cartao-titulo">Registro de uso</div><div className="cartao-desc">Quando cada máquina foi usada no dia (ligada e com a tela desbloqueada).</div></div>
        <div className="vpn-uso-filtros">
          <input type="date" className="entrada" value={dia} max={hojeISO()} onChange={(e) => e.target.value && setDia(e.target.value)} aria-label="Dia" />
          <select className="selecao" value={pessoa} onChange={(e) => setPessoa(e.target.value)} aria-label="Colaborador">
            <option value="">Todos</option>
            {painel.colaboradores.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
        </div>
      </div>
      {eventos === null ? (
        <div className="vazio vpn-vazio"><span className="girando">⏳</span> Carregando…</div>
      ) : resumos.length === 0 ? (
        <div className="vazio vpn-vazio">Nenhum registro neste dia.</div>
      ) : (
        <div className="vpn-uso">
          <div className="vpn-uso-escala" aria-hidden>
            {marcas.map((h) => <span key={h} style={{ left: pos(h * 60) }}>{String(h).padStart(2, '0')}h</span>)}
          </div>
          {resumos.map((r) => (
            <div key={r.usuarioId} className="vpn-uso-linha">
              <button className="vpn-uso-pessoa" onClick={() => setAberto((a) => (a === r.usuarioId ? null : r.usuarioId))} aria-expanded={aberto === r.usuarioId}>
                <strong>{r.nome}</strong>
                <small>{duracao(r.minutos)} em uso{r.primeiro ? ` · de ${hora(r.primeiro)}` : ''}{r.ultimo ? ` às ${hora(r.ultimo)}` : ''}</small>
              </button>
              <div className="vpn-uso-barra">
                <span className="vpn-uso-limite" style={{ left: pos(fh * 60 + fm) }} title={`Desligamento ${painel.config.fim}`} />
                {r.trechos.map(([a, b], i) => (
                  <span key={i} className="vpn-uso-trecho" style={{ left: pos(a), width: `calc(${pos(b)} - ${pos(a)})` }} title={`${duracao(b - a)}`} />
                ))}
                {r.eventos.filter((e) => e.alerta).map((e) => (
                  <span key={e.id} className="vpn-uso-alerta" style={{ left: pos(minutosDoDia(e.em)) }} title={`${rotuloDoEvento(e.tipo)} · ${hora(e.em)}`} />
                ))}
              </div>
              {aberto === r.usuarioId && (
                <ol className="vpn-uso-eventos">
                  {r.eventos.map((e) => (
                    <li key={e.id} className={e.alerta ? 'alerta' : ''}>
                      <span className="vpn-uso-hora">{hora(e.em)}</span> {rotuloDoEvento(e.tipo)} <small>· {e.maquinaNome}</small>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Horário ────────────────────────────────────────────────────────── */

function Horario({ painel, notificar, depois }: PropsSecao) {
  const [inicio, setInicio] = useState(painel.config.inicio);
  const [fim, setFim] = useState(painel.config.fim);
  const [segundos, setSegundos] = useState(String(painel.config.segundosReligar));
  const mudou = inicio !== painel.config.inicio || fim !== painel.config.fim || segundos !== String(painel.config.segundosReligar);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    const r = await chamar('/api/vpn/config', 'PATCH', { inicio, fim, segundosReligar: Number(segundos) });
    if (!r.ok) { notificar(String(r.dados?.erro ?? 'Não foi possível salvar.'), 'erro'); return; }
    await depois('Horário salvo. As máquinas recebem em até 1 minuto.');
  }

  return (
    <form className="cartao vpn-horario" onSubmit={(e) => void salvar(e)}>
      <div className="cartao-cabecalho com-linha">
        <div><div className="cartao-titulo">Horário de uso</div><div className="cartao-desc">Vale todos os dias, no horário de Brasília — o relógio e o fuso da máquina não contam.</div></div>
      </div>
      <div className="vpn-horario-campos">
        <label><span className="rotulo">Pode ligar a partir de</span><input type="time" className="entrada" value={inicio} onChange={(e) => setInicio(e.target.value)} required /></label>
        <label><span className="rotulo">Desliga às</span><input type="time" className="entrada" value={fim} onChange={(e) => setFim(e.target.value)} required /></label>
        <label><span className="rotulo">Religou fora do horário: desliga em</span>
          <span className="vpn-horario-seg"><input type="number" min={10} max={600} className="entrada" value={segundos} onChange={(e) => setSegundos(e.target.value)} required /> segundos</span>
        </label>
      </div>
      <ul className="vpn-horario-regras">
        <li>Às {subtrair(fim, 10)}, {subtrair(fim, 5)} e {subtrair(fim, 1)} aparece um aviso na tela, com o botão <strong>Pedir mais tempo</strong>.</li>
        <li>Às <strong>{fim}</strong> a máquina desliga — mesmo sem internet.</li>
        <li>Se alguém religar fora do horário sem liberação, ela desliga em <strong>{segundos} s</strong> e você recebe um alerta.</li>
      </ul>
      <div className="vpn-horario-rodape">
        <button className="btn btn-primario" disabled={!mudou}>Salvar horário</button>
      </div>
    </form>
  );
}

function subtrair(hhmm: string, minutos: number): string {
  const [h, m] = hhmm.split(':').map(Number);
  const t = (h * 60 + m - minutos + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

/* ── Instalar em uma máquina ────────────────────────────────────────── */

function ModalInstalar({ colaboradores, notificar, aoFechar }: { colaboradores: ColaboradorVpnUI[]; notificar: Notificar; aoFechar: () => void }) {
  const [usuarioId, setUsuarioId] = useState(colaboradores[0]?.id ?? '');
  const [codigo, setCodigo] = useState<{ codigo: string; expiraEm: string; usuarioNome: string } | null>(null);
  const [gerando, setGerando] = useState(false);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') aoFechar(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [aoFechar]);

  async function gerar() {
    setGerando(true);
    const r = await chamar('/api/vpn/pareamentos', 'POST', { usuarioId });
    setGerando(false);
    if (!r.ok) { notificar(String(r.dados?.erro ?? 'Não foi possível gerar o código.'), 'erro'); return; }
    setCodigo(r.dados as unknown as { codigo: string; expiraEm: string; usuarioNome: string });
  }

  return (
    <div className="vpn-modal-fundo" onClick={aoFechar}>
      <div className="vpn-modal" role="dialog" aria-modal="true" aria-label="Instalar o Radar VPN" onClick={(e) => e.stopPropagation()}>
        <button className="btn-icone vpn-modal-fechar" onClick={aoFechar} aria-label="Fechar"><IconeX size={18} /></button>
        <div className="vpn-modal-icone"><IconeEscudo size={28} /></div>
        <h2>Instalar o Radar VPN</h2>
        {!codigo ? (
          <>
            <p>Escolha de quem é a máquina. O código que aparece a seguir é digitado no instalador e vale por 24 horas, uma vez só.</p>
            <label className="rotulo" htmlFor="vpn-dono">Colaborador</label>
            <select id="vpn-dono" className="selecao" value={usuarioId} onChange={(e) => setUsuarioId(e.target.value)}>
              {colaboradores.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
            <button className="btn btn-primario vpn-modal-acao" onClick={() => void gerar()} disabled={!usuarioId || gerando}>
              {gerando ? 'Gerando…' : 'Gerar código de instalação'}
            </button>
          </>
        ) : (
          <>
            <p>Máquina de <strong>{codigo.usuarioNome}</strong>. No instalador, quando pedir, digite:</p>
            <div className="vpn-codigo">
              <span>{codigo.codigo}</span>
              <button
                className="btn-icone"
                onClick={() => { void navigator.clipboard.writeText(codigo.codigo).then(() => notificar('Código copiado.', 'ok')); }}
                aria-label="Copiar código" title="Copiar"
              >
                <IconeCopiar size={17} />
              </button>
            </div>
            <p className="vpn-modal-validade">Vale até {diaHora(codigo.expiraEm)}.</p>
            <ol className="vpn-passos">
              <li>Na máquina, entre com a <strong>conta de administrador</strong> (ou tenha a senha dela em mãos).</li>
              <li>Abra o <strong>Instalar Radar VPN.exe</strong> do pendrive e siga as telas.</li>
              <li>Quando pedir, digite o código acima. Pronto: a máquina aparece aqui em instantes.</li>
            </ol>
          </>
        )}
      </div>
    </div>
  );
}
