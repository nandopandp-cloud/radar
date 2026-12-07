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
/** Arquivos escolhidos de uma vez (cada um vira uma mensagem). */
export const MAXIMO_ARQUIVOS_POR_ENVIO = 10;
/** Teto de uma gravação de voz, em segundos. */
export const DURACAO_MAXIMA_AUDIO = 10 * 60;

export type TipoConversa = 'DIRETA' | 'GRUPO';

/** Arquivo anexado a uma mensagem. O conteúdo fica no R2 e desce por /api/chat/arquivos/<mensagemId>. */
export type ArquivoChat = {
  nome: string;
  tipo: string;
  tamanho: number;
  /** Segundos, quando é uma gravação de voz feita no chat. */
  duracao: number | null;
};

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
  /** Nulo em mensagem só de texto (e depois de apagada). */
  arquivo: ArquivoChat | null;
  /** Só no navegador: enviada, ainda sem confirmação do servidor. */
  pendente?: boolean;
  /** Só no navegador: quanto do arquivo já subiu (0 a 1). */
  progresso?: number;
  /** Só no navegador: o arquivo local, para mostrar a prévia enquanto sobe. */
  local?: string;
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
  const texto = m.texto.replace(/\s+/g, ' ').trim() || (m.arquivo ? descricaoDoArquivo(m.arquivo) : '');
  if (m.tipo === 'SISTEMA') return texto;
  if (m.autorId === meuId) return `Você: ${texto}`;
  return grupo && m.autorNome ? `${m.autorNome.split(' ')[0]}: ${texto}` : texto;
}

/** Normaliza o texto digitado: tira espaços das pontas, mantém as quebras. */
export function limparTexto(bruto: unknown): string {
  return typeof bruto === 'string' ? bruto.replace(/\r\n?/g, '\n').trim() : '';
}

/** Gravação de voz feita no chat (e não um arquivo de áudio qualquer). */
export function ehAudioGravado(a: ArquivoChat): boolean {
  return a.duracao !== null;
}

export function ehImagem(a: ArquivoChat): boolean {
  return /^image\/(png|jpe?g|gif|webp|avif|heic|heif|bmp)$/.test(a.tipo);
}

/** 75 → "1:15". */
export function duracaoTexto(segundos: number): string {
  const s = Math.max(0, Math.round(segundos));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Como o arquivo aparece na prévia da lista e nos avisos. */
export function descricaoDoArquivo(a: ArquivoChat): string {
  if (ehAudioGravado(a)) return `Áudio (${duracaoTexto(a.duracao!)})`;
  if (ehImagem(a)) return 'Imagem';
  return `Arquivo: ${a.nome}`;
}
