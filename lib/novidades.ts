/** O que serve aos dois lados (navegador e servidor) sobre demandas novas. */

/** Evento no canal da pessoa (Pusher) quando chega demanda nova para ela. */
export const EVENTO_DEMANDA_NOVA = 'demanda-nova';

/** Evento do navegador: o provedor do chat repassa o aviso para a tela de demandas. */
export const EVENTO_NAVEGADOR_DEMANDA_NOVA = 'radar:demanda-nova';

export type MotivoNovidade = 'nova' | 'passada' | 'colaboracao';

export type NovidadeUI = { demandaId: string; motivo: MotivoNovidade; porNome: string | null; criadoEm: string };

export type AvisoDemandaNova = { demandaId: string; titulo: string; por: string; motivo: MotivoNovidade };

/** Frase curta do aviso, para o toast e o cartão. */
export function fraseDaNovidade(motivo: MotivoNovidade, por: string | null): string {
  const quem = por?.split(' ')[0] ?? 'Alguém';
  if (motivo === 'passada') return `${quem} passou esta demanda para você`;
  if (motivo === 'colaboracao') return `${quem} incluiu você nesta demanda`;
  return `${quem} lançou esta demanda para você`;
}
