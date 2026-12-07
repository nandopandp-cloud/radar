/**
 * Chat da equipe — tipos e regras que valem no navegador e no servidor.
 *
 * Conversa direta: uma por dupla, criada ao escolher a pessoa. Grupo: tem nome
 * e administradores (quem cria e quem for promovido), que renomeiam, adicionam,
 * removem e promovem membros. Qualquer membro pode sair.
 */

export const TAMANHO_MAXIMO_MENSAGEM = 4000;
export const TAMANHO_MAXIMO_NOME_GRUPO = 80;
export const MAXIMO_MEMBROS_GRUPO = 100;
/** Quantas mensagens vêm por vez ao abrir ou rolar a conversa para cima. */
export const MENSAGENS_POR_PAGINA = 50;

export type TipoConversa = 'DIRETA' | 'GRUPO';

export type MensagemUI = {
  id: string;
  conversaId: string;
  autorId: string | null;
  autorNome: string | null;
  /** Vazio quando a mensagem foi apagada. */
  texto: string;
  tipo: 'TEXTO' | 'SISTEMA';
  criadaEm: string;
  editadaEm: string | null;
  apagada: boolean;
  /** Só no navegador: enviada, ainda sem confirmação do servidor. */
  pendente?: boolean;
};

export type ParticipanteUI = {
  id: string;
  nome: string;
  administrador: boolean;
  /** Conta desativada no Radar: continua na lista, mas não recebe nada novo. */
  ativo: boolean;
};

export type ConversaUI = {
  id: string;
  tipo: TipoConversa;
  nome: string | null;
  criadaPorId: string | null;
  participantes: ParticipanteUI[];
  ultima: MensagemUI | null;
  ultimaEm: string;
  naoLidas: number;
  souAdministrador: boolean;
};

/** Pessoa que pode entrar numa conversa (recorte mínimo: sem e-mail nem perfil). */
export type PessoaChat = { id: string; nome: string; avatar: string | null };

/** Eventos que o servidor manda pelo canal de tempo real de cada pessoa. */
export const EVENTO_MENSAGEM = 'mensagem';
export const EVENTO_CONVERSA = 'conversa';
export const EVENTO_LIDA = 'lida';

export function canalDoUsuario(usuarioId: string): string {
  return `private-usuario-${usuarioId}`;
}

export function chaveDireta(a: string, b: string): string {
  return [a, b].sort().join(':');
}

/** O nome que a conversa mostra: o do grupo, ou o da outra pessoa. */
export function tituloDaConversa(c: ConversaUI, meuId: string): string {
  if (c.tipo === 'GRUPO') return c.nome || 'Grupo sem nome';
  return c.participantes.find((p) => p.id !== meuId)?.nome ?? 'Conversa encerrada';
}

/** A outra pessoa da conversa direta (nula em grupo). */
export function outraPessoa(c: ConversaUI, meuId: string): ParticipanteUI | null {
  if (c.tipo !== 'DIRETA') return null;
  return c.participantes.find((p) => p.id !== meuId) ?? null;
}

/** Resumo de uma linha para a lista de conversas. */
export function previaDaMensagem(m: MensagemUI | null, meuId: string, grupo: boolean): string {
  if (!m) return 'Nenhuma mensagem ainda';
  if (m.apagada) return 'Mensagem apagada';
  const texto = m.texto.replace(/\s+/g, ' ').trim();
  if (m.tipo === 'SISTEMA') return texto;
  if (m.autorId === meuId) return `Você: ${texto}`;
  return grupo && m.autorNome ? `${m.autorNome.split(' ')[0]}: ${texto}` : texto;
}

/** Normaliza o texto digitado: tira espaços das pontas, mantém as quebras. */
export function limparTexto(bruto: unknown): string {
  return typeof bruto === 'string' ? bruto.replace(/\r\n?/g, '\n').trim() : '';
}
