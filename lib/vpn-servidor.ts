import { createHash, randomBytes, randomInt } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { sessaoAtual, type Sessao } from '@/lib/auth';
import { CATEGORIAS_VPN, IDS_CATEGORIAS, urlDaFonte } from '@/lib/vpn-categorias';
import {
  MINUTOS_SEM_SINAL, TIPOS_EVENTO_VPN, type ConfigVpnUI, type EventoVpnUI, type MaquinaVpnUI, type PainelVpnUI,
} from '@/lib/vpn';

/* ── Quem usa o módulo ──────────────────────────────────────────────── */

type Negado = { erro: string; codigo: number };

export function negadoVpn(n: Negado) {
  return NextResponse.json({ erro: n.erro }, { status: n.codigo });
}

/**
 * O módulo VPN é só do André (marcação `gestorVpn`) — e da conta de teste,
 * como nos documentos. Lido do banco a cada pedido: tirar a marcação vale na
 * hora. Entrando na conta de outra pessoa por link de acesso, fica fechado.
 */
export async function acessoVpn(): Promise<{ sessao: Sessao } | Negado> {
  const sessao = await sessaoAtual();
  if (!sessao) return { erro: 'Não autenticado.', codigo: 401 };
  if (sessao.personificadoPor) return { erro: 'O módulo VPN fica fechado no acesso pela conta de outra pessoa.', codigo: 403 };
  const u = await prisma.usuario.findUnique({
    where: { id: sessao.sub },
    select: { ativo: true, gestorVpn: true, recursosExperimentais: true },
  });
  if (!u?.ativo || !(u.gestorVpn || u.recursosExperimentais)) return { erro: 'Só o responsável pelo Radar VPN acessa este módulo.', codigo: 403 };
  return { sessao };
}

/* ── O agente ───────────────────────────────────────────────────────── */

export const sha256 = (t: string) => createHash('sha256').update(t).digest('hex');

/** Código de pareamento legível (sem 0/O, 1/I): "K7Q2-9XPD". */
export function novoCodigoPareamento(): string {
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const c = Array.from({ length: 8 }, () => alfabeto[randomInt(alfabeto.length)]).join('');
  return `${c.slice(0, 4)}-${c.slice(4)}`;
}

export const normalizarCodigo = (c: unknown) => (typeof c === 'string' ? c.toUpperCase().replace(/[^A-Z0-9]/g, '') : '');

export const novoTokenAgente = () => randomBytes(32).toString('base64url');

/** A máquina dona do token do pedido (cabeçalho Authorization: Bearer …), ou null. */
export async function maquinaDoAgente(req: Request) {
  const token = /^Bearer\s+([A-Za-z0-9_-]{20,100})$/.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return null;
  const m = await prisma.vpnMaquina.findUnique({
    where: { tokenHash: sha256(token) },
    select: {
      id: true, nome: true, ativa: true, ultimoSinal: true, versaoAgente: true,
      usuario: { select: { id: true, nome: true, ativo: true, vpnPerfilId: true } },
    },
  });
  if (!m || !m.ativa || !m.usuario.ativo) return null;
  return m;
}

export const AGENTE_NAO_AUTORIZADO = { erro: 'Máquina não autorizada.', codigo: 401 };

/* ── Horário (sempre em Brasília; o Brasil não tem horário de verão desde 2019) ── */

const FUSO = '-03:00';

/** O dia de hoje em Brasília (AAAA-MM-DD). */
function diaEmBrasilia(agora = new Date()): string {
  return new Date(agora.getTime() - 3 * 3600_000).toISOString().slice(0, 10);
}

/** Hoje, neste horário de Brasília ("18:10"), como instante. */
export function hojeAs(hhmm: string, agora = new Date()): Date {
  return new Date(`${diaEmBrasilia(agora)}T${hhmm}:00${FUSO}`);
}

export const ehHorario = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

export async function configVpn(): Promise<ConfigVpnUI> {
  const c = await prisma.vpnConfig.findUnique({ where: { id: 'geral' } });
  return { inicio: c?.inicio ?? '06:00', fim: c?.fim ?? '18:10', segundosReligar: c?.segundosReligar ?? 25 };
}

/** Até quando cada pessoa está liberada para passar do horário (só as liberações ainda valendo). */
export async function liberacoesAtivas(usuarioIds?: string[]): Promise<Map<string, Date>> {
  const linhas = await prisma.vpnLiberacaoHorario.groupBy({
    by: ['usuarioId'],
    where: { ate: { gt: new Date() }, ...(usuarioIds ? { usuarioId: { in: usuarioIds } } : {}) },
    _max: { ate: true },
  });
  return new Map(linhas.map((l) => [l.usuarioId, l._max.ate!]));
}

/* ── A política que o agente aplica ─────────────────────────────────── */

/**
 * Tudo o que a máquina precisa saber: horário, liberação de tempo, categorias
 * bloqueadas (com as fontes das listas), exceções e os pedidos recentes da
 * pessoa (para avisar "seu pedido foi aprovado"). `versao` muda só quando
 * algo disso muda — o agente pergunta a cada minuto e quase sempre recebe 304.
 */
export async function politicaDaMaquina(m: NonNullable<Awaited<ReturnType<typeof maquinaDoAgente>>>) {
  const usuarioId = m.usuario.id;
  const [config, perfil, regras, liberacao, pedidos] = await Promise.all([
    configVpn(),
    m.usuario.vpnPerfilId
      ? prisma.vpnPerfil.findUnique({ where: { id: m.usuario.vpnPerfilId } })
      : prisma.vpnPerfil.findFirst({ where: { padrao: true } }),
    prisma.vpnRegra.findMany({ select: { perfilId: true, dominio: true, acao: true } }),
    liberacoesAtivas([usuarioId]),
    prisma.vpnPedido.findMany({
      where: { usuarioId, criadoEm: { gte: new Date(Date.now() - 24 * 3600_000) } },
      select: { id: true, tipo: true, dominio: true, minutos: true, status: true, respondidoEm: true },
      orderBy: { criadoEm: 'desc' },
      take: 20,
    }),
  ]);
  // Regras: as gerais primeiro; as do perfil da pessoa vencem para o mesmo domínio.
  const porDominio = new Map<string, string>();
  for (const r of regras) if (r.perfilId === null) porDominio.set(r.dominio, r.acao);
  for (const r of regras) if (perfil && r.perfilId === perfil.id) porDominio.set(r.dominio, r.acao);
  const bloqueadas = new Set((perfil?.categorias ?? []).filter((c) => IDS_CATEGORIAS.includes(c)));

  const corpo = {
    maquina: { id: m.id, nome: m.nome, usuarioNome: m.usuario.nome },
    horario: { inicio: config.inicio, fim: config.fim, fuso: FUSO, segundosReligar: config.segundosReligar },
    liberadoAte: liberacao.get(usuarioId)?.toISOString() ?? null,
    perfil: perfil ? { id: perfil.id, nome: perfil.nome } : null,
    categorias: CATEGORIAS_VPN.filter((c) => bloqueadas.has(c.id)).map((c) => ({
      id: c.id, nome: c.nome, icone: c.icone, fontes: c.fontes.map(urlDaFonte), dominios: c.brasil,
    })),
    liberar: [...porDominio].filter(([, a]) => a === 'liberar').map(([d]) => d).sort(),
    bloquear: [...porDominio].filter(([, a]) => a === 'bloquear').map(([d]) => d).sort(),
    pedidos: pedidos.map((p) => ({ ...p, respondidoEm: p.respondidoEm?.toISOString() ?? null })),
  };
  const versao = createHash('sha1').update(JSON.stringify(corpo)).digest('base64url');
  return { versao, ...corpo };
}

/** Campos de um perfil vindos da tela (só os presentes; categorias desconhecidas são ignoradas). */
export function dadosDoPerfil(corpo: unknown): { nome?: string; descricao?: string | null; categorias?: string[] } | { erro: string } {
  const c = (corpo ?? {}) as Record<string, unknown>;
  const dados: { nome?: string; descricao?: string | null; categorias?: string[] } = {};
  if ('nome' in c) {
    const nome = typeof c.nome === 'string' ? c.nome.trim().slice(0, 40) : '';
    if (!nome) return { erro: 'Dê um nome ao perfil.' };
    dados.nome = nome;
  }
  if ('descricao' in c) dados.descricao = typeof c.descricao === 'string' ? c.descricao.trim().slice(0, 200) || null : null;
  if ('categorias' in c) {
    if (!Array.isArray(c.categorias)) return { erro: 'Categorias inválidas.' };
    dados.categorias = [...new Set(c.categorias.filter((x): x is string => typeof x === 'string' && IDS_CATEGORIAS.includes(x)))];
  }
  return dados;
}

/* ── O painel do André ──────────────────────────────────────────────── */

function situacaoDaMaquina(ultimoSinal: Date | null, ultimoTipo: string | null): MaquinaVpnUI['situacao'] {
  if (ultimoSinal && Date.now() - ultimoSinal.getTime() < MINUTOS_SEM_SINAL * 60_000) return 'online';
  // Sumiu sem avisar que ia desligar: o agente pode ter sido derrubado (ou a energia caiu).
  const desligouDireito = ultimoTipo === 'desligou' || ultimoTipo === 'desligamento_programado'
    || ultimoTipo === 'suspendeu' || ultimoTipo === 'religou_fora_do_horario';
  return ultimoSinal && !desligouDireito ? 'sem_sinal' : 'desligada';
}

type LinhaEvento = {
  id: string; tipo: string; em: Date; alerta: boolean; vistoEm: Date | null; detalhe: unknown;
  usuario: { id: string; nome: string }; maquina: { id: string; nome: string };
};

export function eventoUI(e: LinhaEvento): EventoVpnUI {
  return {
    id: e.id, tipo: e.tipo, em: e.em.toISOString(), alerta: e.alerta, vistoEm: e.vistoEm?.toISOString() ?? null,
    usuarioId: e.usuario.id, usuarioNome: e.usuario.nome, maquinaId: e.maquina.id, maquinaNome: e.maquina.nome,
    detalhe: e.detalhe && typeof e.detalhe === 'object' ? (e.detalhe as Record<string, unknown>) : null,
  };
}

export const SELECAO_EVENTO = {
  id: true, tipo: true, em: true, alerta: true, vistoEm: true, detalhe: true,
  usuario: { select: { id: true, nome: true } }, maquina: { select: { id: true, nome: true } },
} as const;

export async function painelVpn(): Promise<PainelVpnUI> {
  const [config, maquinas, perfis, regras, colaboradores, pedidos, alertas, liberacoes] = await Promise.all([
    configVpn(),
    prisma.vpnMaquina.findMany({
      orderBy: { criadoEm: 'asc' },
      select: {
        id: true, nome: true, windows: true, versaoAgente: true, ativa: true, ultimoSinal: true, criadoEm: true,
        usuario: { select: { id: true, nome: true } },
        eventos: { orderBy: { em: 'desc' }, take: 1, select: { tipo: true, em: true } },
      },
    }),
    prisma.vpnPerfil.findMany({ orderBy: [{ padrao: 'desc' }, { nome: 'asc' }], include: { _count: { select: { usuarios: true } } } }),
    prisma.vpnRegra.findMany({ orderBy: { dominio: 'asc' } }),
    // Colaboradores: todos os ativos que não cuidam do módulo (o André não tem agente).
    prisma.usuario.findMany({
      where: { ativo: true, gestorVpn: false },
      orderBy: { nome: 'asc' },
      select: { id: true, nome: true, avatar: true, vpnPerfilId: true, _count: { select: { vpnMaquinas: true } } },
    }),
    prisma.vpnPedido.findMany({
      where: { OR: [{ status: 'pendente' }, { respondidoEm: { gte: new Date(Date.now() - 7 * 86400_000) } }] },
      orderBy: { criadoEm: 'desc' },
      take: 60,
      select: {
        id: true, tipo: true, dominio: true, minutos: true, motivo: true, status: true, respondidoPorNome: true,
        respondidoEm: true, criadoEm: true, usuario: { select: { id: true, nome: true } }, maquina: { select: { nome: true } },
      },
    }),
    prisma.vpnEvento.findMany({
      where: { alerta: true, OR: [{ vistoEm: null }, { em: { gte: new Date(Date.now() - 7 * 86400_000) } }] },
      orderBy: { em: 'desc' },
      take: 50,
      select: SELECAO_EVENTO,
    }),
    liberacoesAtivas(),
  ]);
  const padrao = perfis.find((p) => p.padrao);
  return {
    config,
    maquinas: maquinas.map((m) => ({
      id: m.id, nome: m.nome, windows: m.windows, versaoAgente: m.versaoAgente, ativa: m.ativa,
      usuarioId: m.usuario.id, usuarioNome: m.usuario.nome, ultimoSinal: m.ultimoSinal?.toISOString() ?? null,
      situacao: m.ativa ? situacaoDaMaquina(m.ultimoSinal, m.eventos[0]?.tipo ?? null) : 'desligada',
      ultimoEvento: m.eventos[0] ? { tipo: m.eventos[0].tipo, em: m.eventos[0].em.toISOString() } : null,
      criadoEm: m.criadoEm.toISOString(),
    })),
    perfis: perfis.map((p) => ({
      id: p.id, nome: p.nome, descricao: p.descricao, categorias: p.categorias, padrao: p.padrao,
      // Quem não escolheu perfil está no padrão.
      pessoas: p._count.usuarios + (p.padrao ? colaboradores.filter((c) => !c.vpnPerfilId).length : 0),
    })),
    regras: regras.map((r) => ({
      id: r.id, perfilId: r.perfilId, dominio: r.dominio, acao: r.acao === 'bloquear' ? 'bloquear' : 'liberar',
      observacao: r.observacao, criadoPorNome: r.criadoPorNome, criadoEm: r.criadoEm.toISOString(),
    })),
    colaboradores: colaboradores.map((c) => ({
      id: c.id, nome: c.nome, avatar: c.avatar, perfilId: c.vpnPerfilId ?? padrao?.id ?? null,
      maquinas: c._count.vpnMaquinas, liberadoAte: liberacoes.get(c.id)?.toISOString() ?? null,
    })),
    pedidos: pedidos.map((p) => ({
      id: p.id, tipo: p.tipo === 'tempo' ? 'tempo' : 'site', dominio: p.dominio, minutos: p.minutos, motivo: p.motivo,
      status: p.status === 'aprovado' ? 'aprovado' : p.status === 'recusado' ? 'recusado' : 'pendente',
      usuarioId: p.usuario.id, usuarioNome: p.usuario.nome, maquinaNome: p.maquina.nome,
      respondidoPorNome: p.respondidoPorNome, respondidoEm: p.respondidoEm?.toISOString() ?? null, criadoEm: p.criadoEm.toISOString(),
    })),
    alertas: alertas.map(eventoUI),
  };
}

export const ehAlerta = (tipo: string) => tipo in TIPOS_EVENTO_VPN && TIPOS_EVENTO_VPN[tipo as keyof typeof TIPOS_EVENTO_VPN].alerta;
