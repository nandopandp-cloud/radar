import { semFormatacao } from '@/lib/formato';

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

/** As reações rápidas, na ordem em que aparecem ao passar o mouse (o "+" abre todas). */
export const REACOES = [
  { emoji: '👍', nome: 'Curtir' },
  { emoji: '👎', nome: 'Descurtir' },
  { emoji: '❤️', nome: 'Amei' },
  { emoji: '🎉', nome: 'Comemorar' },
  { emoji: '🚀', nome: 'Foguete' },
] as const;

/**
 * Um único emoji (com tom de pele, sequências com ZWJ — 🤦‍♂️ — e bandeiras):
 * qualquer um vale como reação, mas nunca texto comum.
 */
const UM_EMOJI = /^(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*)$/u;

export function ehReacao(emoji: unknown): emoji is string {
  return typeof emoji === 'string' && emoji.length <= 32 && UM_EMOJI.test(emoji);
}

/** Uma reação e quem a deu, na ordem em que reagiram. */
export type ReacaoUI = { emoji: string; pessoas: { id: string; nome: string }[] };

/** Minha reação atual na mensagem, se houver. */
export function minhaReacao(reacoes: ReacaoUI[] | undefined, meuId: string): string | null {
  return reacoes?.find((r) => r.pessoas.some((p) => p.id === meuId))?.emoji ?? null;
}

/** As reações depois de eu trocar a minha (null tira). Para mostrar antes de o servidor responder. */
export function trocarReacao(
  reacoes: ReacaoUI[] | undefined,
  eu: { id: string; nome: string },
  emoji: string | null,
): ReacaoUI[] {
  const sem = (reacoes ?? [])
    .map((r) => ({ ...r, pessoas: r.pessoas.filter((p) => p.id !== eu.id) }))
    .filter((r) => r.pessoas.length > 0);
  if (!emoji) return sem;
  const grupo = sem.find((r) => r.emoji === emoji);
  if (grupo) return sem.map((r) => (r === grupo ? { ...r, pessoas: [...r.pessoas, eu] } : r));
  return [...sem, { emoji, pessoas: [eu] }];
}

/** A mensagem citada numa resposta: só o necessário para o trecho no balão. */
export type CitacaoUI = {
  id: string;
  autorId: string | null;
  autorNome: string | null;
  /** Trecho do texto (ou a descrição do arquivo); vazio se a original foi apagada. */
  trecho: string;
  apagada: boolean;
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
  /** Chamada de vídeo (Google Meet) iniciada por quem mandou; o texto fica vazio. */
  chamada?: ChamadaChat | null;
  /** GIF escolhido na busca (GIPHY); o texto fica vazio. */
  gif?: GifChat | null;
  /** Veio de outra conversa pelo "Encaminhar". */
  encaminhada?: boolean;
  /** A mensagem que esta responde, quando for resposta. */
  resposta?: CitacaoUI | null;
  /** Vazia em mensagem sem reação (e depois de apagada). */
  reacoes?: ReacaoUI[];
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
  /** Das não lidas, quantas me marcam com @. */
  mencoes: number;
  souAdministrador: boolean;
};

/** Pessoa que pode entrar numa conversa (recorte mínimo: sem e-mail nem perfil). */
export type PessoaChat = { id: string; nome: string; avatar: string | null };

/* ── Status (disponível, ocupado…) ─────────────────────────────────────── */

export type StatusChat = 'DISPONIVEL' | 'OCUPADO' | 'EM_REUNIAO' | 'AUSENTE' | 'OFFLINE';

/** O que a pessoa pode escolher, na ordem do menu. */
export const STATUS_CHAT: { valor: StatusChat; nome: string; descricao: string }[] = [
  { valor: 'DISPONIVEL', nome: 'Disponível', descricao: 'Pode chamar' },
  { valor: 'OCUPADO', nome: 'Ocupado', descricao: 'Focado; responde quando der' },
  { valor: 'EM_REUNIAO', nome: 'Em reunião', descricao: 'Responde depois da reunião' },
  { valor: 'AUSENTE', nome: 'Ausente', descricao: 'Longe do computador' },
  { valor: 'OFFLINE', nome: 'Aparecer offline', descricao: 'Os outros veem você como offline' },
];

export function ehStatusChat(v: unknown): v is StatusChat {
  return typeof v === 'string' && STATUS_CHAT.some((s) => s.valor === v);
}

/** Nome para mostrar a quem vê o status (o "aparecer offline" aparece só como Offline). */
export function nomeDoStatus(s: StatusChat): string {
  return s === 'OFFLINE' ? 'Offline' : STATUS_CHAT.find((x) => x.valor === s)?.nome ?? 'Disponível';
}

/** Canal de presença do Pusher: diz quem está com o Radar aberto agora. */
export const CANAL_PRESENCA = 'presence-radar-chat';
/** Evento no canal de presença: alguém trocou o status. */
export const EVENTO_STATUS = 'status';

/** Para quantas conversas dá para encaminhar uma mensagem de uma vez. */
export const MAXIMO_DESTINOS_ENCAMINHAR = 10;
/** Quantas mensagens dá para encaminhar de uma vez (seleção múltipla). */
export const MAXIMO_MENSAGENS_ENCAMINHAR = 30;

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
  const texto = semFormatacao(m.texto).replace(/\s+/g, ' ').trim()
    || (m.chamada ? '📹 Chamada de vídeo' : m.gif ? 'GIF' : m.arquivo ? descricaoDoArquivo(m.arquivo) : '');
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

/** Um GIF do GIPHY: o endereço da animação e o tamanho, para reservar o espaço. */
export type GifChat = { id: string; url: string; largura: number; altura: number; titulo: string };

/** Uma sala do Google Meet: o endereço e o código (abc-mnop-xyz). */
export type ChamadaChat = { url: string; codigo: string };

/** Só salas do Google Meet viram chamada (nada de link de qualquer lugar). */
export function chamadaValida(v: unknown): ChamadaChat | null {
  if (!v || typeof v !== 'object') return null;
  const url = typeof (v as { url?: unknown }).url === 'string' ? (v as { url: string }).url : '';
  const m = /^https:\/\/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})$/.exec(url);
  return m ? { url, codigo: m[1] } : null;
}

/** Só GIFs servidos pelo GIPHY entram numa mensagem (nada de imagem de qualquer lugar). */
export function gifValido(v: unknown): GifChat | null {
  if (!v || typeof v !== 'object') return null;
  const g = v as Record<string, unknown>;
  const url = typeof g.url === 'string' ? g.url : '';
  const id = typeof g.id === 'string' ? g.id : '';
  const largura = Number(g.largura);
  const altura = Number(g.altura);
  if (!/^[A-Za-z0-9]{1,64}$/.test(id)) return null;
  if (!/^https:\/\/(media\d?|i)\.giphy\.com\/[^\s?#]+\.(gif|webp|mp4)(\?[^\s#]*)?$/.test(url) || url.length > 500) return null;
  if (!(largura > 0 && largura <= 2000 && altura > 0 && altura <= 2000)) return null;
  const titulo = typeof g.titulo === 'string' ? g.titulo.slice(0, 140) : '';
  return { id, url, largura: Math.round(largura), altura: Math.round(altura), titulo };
}

/** A citação de uma mensagem que está na tela — para mostrar a resposta antes de o servidor confirmar. */
export function citacaoDe(m: MensagemUI): CitacaoUI {
  const texto = semFormatacao(m.texto).replace(/\s+/g, ' ').trim();
  const trecho = texto || (m.chamada ? 'Chamada de vídeo' : m.gif ? 'GIF' : m.arquivo ? descricaoDoArquivo(m.arquivo) : '');
  return {
    id: m.id,
    autorId: m.autorId,
    autorNome: m.autorNome,
    trecho: trecho.length > 160 ? `${trecho.slice(0, 159)}…` : trecho,
    apagada: m.apagada,
  };
}
