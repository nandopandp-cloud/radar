import { prisma } from '@/lib/prisma';
import { avisar } from '@/lib/chat-servidor';
import { EVENTO_DEMANDA_NOVA, type MotivoNovidade } from '@/lib/novidades';

/**
 * "Tem demanda nova para você": quando alguém lança uma demanda para outra
 * pessoa, passa a dela adiante ou põe alguém como colaborador. Vira selo na
 * barra lateral e nos cartões até a pessoa abrir a demanda; quem está com o
 * Radar aberto recebe o aviso na hora (pelo mesmo canal do chat).
 *
 * Quem fez a ação nunca recebe novidade da própria ação. Demandas criadas
 * pela recorrência não entram: são rotina, e virariam ruído todo dia.
 */
export async function registrarNovidades(
  demanda: { id: string; titulo: string },
  para: { usuarioId: string; motivo: MotivoNovidade }[],
  por: { id: string; nome: string },
): Promise<void> {
  const vistos = new Set<string>();
  const lista = para.filter((p) => p.usuarioId !== por.id && !vistos.has(p.usuarioId) && vistos.add(p.usuarioId));
  if (lista.length === 0) return;
  try {
    await prisma.$transaction(lista.map((p) => prisma.novidadeDemanda.upsert({
      where: { demandaId_usuarioId: { demandaId: demanda.id, usuarioId: p.usuarioId } },
      create: { demandaId: demanda.id, usuarioId: p.usuarioId, motivo: p.motivo, porNome: por.nome },
      // Já estava marcada (ex.: passaram de volta): atualiza o motivo e a hora.
      update: { motivo: p.motivo, porNome: por.nome, criadoEm: new Date() },
    })));
    for (const motivo of new Set(lista.map((p) => p.motivo))) {
      await avisar(
        lista.filter((p) => p.motivo === motivo).map((p) => p.usuarioId),
        EVENTO_DEMANDA_NOVA,
        { demandaId: demanda.id, titulo: demanda.titulo.slice(0, 120), por: por.nome, motivo },
      );
    }
  } catch (e) {
    // A demanda já está gravada; perder o selo não pode derrubar a ação.
    console.error('[demandas] falha ao registrar novidade:', e);
  }
}
