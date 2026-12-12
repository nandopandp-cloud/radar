/**
 * Radar VPN — o que serve aos dois lados (tela do André e servidor).
 * O agente do Windows fala com /api/vpn/agente/* (ver docs/radar-vpn.md).
 */

/** O que o agente registra. `alerta` aparece em destaque no painel do André. */
export const TIPOS_EVENTO_VPN = {
  ligou: { rotulo: 'Ligou a máquina', alerta: false },
  desligou: { rotulo: 'Desligou a máquina', alerta: false },
  entrou: { rotulo: 'Entrou no Windows', alerta: false },
  saiu: { rotulo: 'Saiu do Windows', alerta: false },
  bloqueou: { rotulo: 'Bloqueou a tela', alerta: false },
  desbloqueou: { rotulo: 'Desbloqueou a tela', alerta: false },
  suspendeu: { rotulo: 'Entrou em suspensão', alerta: false },
  retomou: { rotulo: 'Voltou da suspensão', alerta: false },
  desligamento_programado: { rotulo: 'Desligada no fim do expediente', alerta: false },
  desligamento_falhou: { rotulo: 'Não conseguiu desligar a máquina (vai tentar de novo)', alerta: true },
  religou_fora_do_horario: { rotulo: 'Religou fora do horário (desligada em seguida)', alerta: true },
  hora_alterada: { rotulo: 'Tentou alterar o relógio da máquina', alerta: true },
  fuso_alterado: { rotulo: 'Alterou o fuso horário da máquina', alerta: true },
  desvio_bloqueado: { rotulo: 'Tentativa de desviar o bloqueio', alerta: true },
  desligou_inesperado: { rotulo: 'Desligou sem o procedimento normal (energia ou botão)', alerta: false },
  agente_iniciado: { rotulo: 'Radar VPN iniciado', alerta: false },
  agente_atualizado: { rotulo: 'Radar VPN atualizado', alerta: false },
  agente_parado: { rotulo: 'O Radar VPN foi parado por um administrador da máquina', alerta: true },
  agente_removido: { rotulo: 'O Radar VPN foi removido da máquina', alerta: true },
} as const;

export type TipoEventoVpn = keyof typeof TIPOS_EVENTO_VPN;

export function ehTipoEventoVpn(t: unknown): t is TipoEventoVpn {
  return typeof t === 'string' && Object.prototype.hasOwnProperty.call(TIPOS_EVENTO_VPN, t);
}

export function rotuloDoEvento(tipo: string): string {
  return ehTipoEventoVpn(tipo) ? TIPOS_EVENTO_VPN[tipo].rotulo : tipo;
}

/** Sem sinal há mais que isso, com a máquina ligada: aparece como "sem sinal". */
export const MINUTOS_SEM_SINAL = 5;

/** Minutos que o colaborador pode pedir a mais. */
export const OPCOES_MAIS_TEMPO = [15, 30, 60, 120] as const;

/** Domínio limpo: minúsculo, sem protocolo, caminho, porta ou "www." — ou null se não parecer domínio. */
export function limparDominio(bruto: unknown): string | null {
  if (typeof bruto !== 'string') return null;
  let d = bruto.trim().toLowerCase();
  d = d.replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/^\*\./, '').replace(/^www\./, '').replace(/\.$/, '');
  if (d.length < 3 || d.length > 253) return null;
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) return null;
  if (d.split('.').some((p) => !p || p.length > 63 || p.startsWith('-') || p.endsWith('-'))) return null;
  return d;
}

/* ── Formatos da tela ───────────────────────────────────────────────── */

export type MaquinaVpnUI = {
  id: string; nome: string; windows: string | null; versaoAgente: string | null;
  usuarioId: string; usuarioNome: string; ativa: boolean;
  ultimoSinal: string | null;
  /** 'online' (sinal recente), 'sem_sinal' (estava ligada e sumiu), 'desligada'. */
  situacao: 'online' | 'sem_sinal' | 'desligada';
  ultimoEvento: { tipo: string; em: string } | null;
  criadoEm: string;
};

export type PerfilVpnUI = {
  id: string; nome: string; descricao: string | null; categorias: string[]; padrao: boolean; pessoas: number;
};

export type RegraVpnUI = {
  id: string; perfilId: string | null; dominio: string; acao: 'liberar' | 'bloquear';
  observacao: string | null; criadoPorNome: string; criadoEm: string;
};

export type ColaboradorVpnUI = {
  id: string; nome: string; avatar: string | null; perfilId: string | null; maquinas: number;
  liberadoAte: string | null;
};

export type PedidoVpnUI = {
  id: string; tipo: 'site' | 'tempo'; dominio: string | null; minutos: number | null; motivo: string | null;
  status: 'pendente' | 'aprovado' | 'recusado'; usuarioId: string; usuarioNome: string; maquinaNome: string;
  respondidoPorNome: string | null; respondidoEm: string | null; criadoEm: string;
};

export type EventoVpnUI = {
  id: string; tipo: string; em: string; alerta: boolean; vistoEm: string | null;
  usuarioId: string; usuarioNome: string; maquinaId: string; maquinaNome: string;
  detalhe: Record<string, unknown> | null;
};

export type ConfigVpnUI = { inicio: string; fim: string; segundosReligar: number };

export type PainelVpnUI = {
  config: ConfigVpnUI;
  maquinas: MaquinaVpnUI[];
  perfis: PerfilVpnUI[];
  regras: RegraVpnUI[];
  colaboradores: ColaboradorVpnUI[];
  pedidos: PedidoVpnUI[];
  alertas: EventoVpnUI[];
};
