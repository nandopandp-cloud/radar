export type UsuarioResumo = {
  id: string;
  nome: string;
  email: string;
  equipe: string | null;
};

export type Usuario = UsuarioResumo & {
  perfil: string;
  ativo: boolean;
  avatar?: string | null;
  criadoEm?: string;
  _count?: { demandas: number };
};

/** Vínculo da demanda com a regra que a criou, quando houver. */
export type RecorrenciaDaDemanda = {
  id: string;
  frequencia: string;
  intervalo: number;
  diaDoMes: number | null;
  diasSemana: number[];
  apenasDiasUteis: boolean;
  inicio: string;
  ativa: boolean;
};

export type Demanda = {
  id: string;
  titulo: string;
  descricao: string | null;
  prioridade: string;
  status: string;
  origem: string;
  solicitante: string | null;
  categoria: string | null;
  inicio: string | null;
  prazo: string;
  concluidaEm: string | null;
  vezesAlertada: number;
  /** Quantas vezes um analista adiou o prazo. Admin vê como selo no cartão. */
  reagendamentos?: number;
  autorId: string;
  autor: UsuarioResumo;
  criadoEm: string;
  recorrenciaId?: string | null;
  recorrencia?: RecorrenciaDaDemanda | null;
  _count?: { comentarios: number };
  /** Pessoas que um admin adicionou além do responsável. */
  colaboradores?: { usuario: { id: string; nome: string } }[];
};

export type SessaoUI = {
  id: string;
  nome: string;
  email: string;
  perfil: 'ANALISTA' | 'ADMIN';
  avatar?: string | null;
  /** Presente só quando um admin entrou nesta conta por link de acesso. */
  personificadoPor?: { id: string; nome: string } | null;
  /** Libera as telas ainda em avaliação — hoje, a área de documentos. */
  recursosExperimentais?: boolean;
  /**
   * Como a pessoa vê a área de documentos: inteira ("completo"), só o que
   * compartilharam com ela ("compartilhado") ou nada (nulo, sem aba).
   */
  documentos?: 'completo' | 'compartilhado' | null;
  /** Vê a aba Conversas (chat da equipe). */
  chat?: boolean;
  /** Vê o módulo Radar VPN (só o André, e a conta de teste). */
  vpn?: boolean;
};


/** Metadados de um anexo. O conteúdo fica em /api/anexos/<id>. */
export type Anexo = {
  id: string;
  nome: string;
  tipo: string;
  tamanho: number;
  autorNome: string;
  criadoEm: string;
};

/** Pessoa que pode ser marcada com @ — o recorte de /api/usuarios/mencionaveis. */
export type Mencionavel = {
  id: string;
  nome: string;
  avatar?: string | null;
};

export type Comentario = {
  id: string;
  texto: string;
  autorId: string | null;
  autorNome: string;
  criadoEm: string;
  autor?: { avatar?: string | null } | null;
  /** Quem foi marcado com @ neste comentário. */
  mencoes?: { usuario: { id: string; nome: string } }[];
  /** Reações (👍, ❤️…), agrupadas por emoji, como no chat. */
  reacoes?: { emoji: string; pessoas: { id: string; nome: string }[] }[];
};

/** Uma troca da data de entrega — o histórico que só o admin vê. */
export type Reagendamento = {
  id: string;
  prazoAnterior: string;
  prazoNovo: string;
  /** Dias que faltavam para o prazo anterior quando ele foi trocado. */
  diasAntes: number;
  usuarioNome: string;
  perfil: string;
  personificadoPor: string | null;
  criadoEm: string;
};

export type Toast = { id: number; texto: string; tipo: 'ok' | 'erro' | 'info' };
export type Notificar = (texto: string, tipo?: Toast['tipo']) => void;
