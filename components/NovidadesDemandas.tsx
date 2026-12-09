'use client';

import { createContext, useContext } from 'react';
import { fraseDaNovidade, type NovidadeUI } from '@/lib/novidades';

/**
 * As demandas novas para quem está usando (ainda não abertas), para os
 * cartões do quadro, da lista e do calendário mostrarem o selo "Nova".
 * Quem preenche é o App (components/App.tsx).
 */
const Ctx = createContext<Map<string, NovidadeUI>>(new Map());

export const ProvedorNovidades = Ctx.Provider;

export function useNovidade(demandaId: string): NovidadeUI | null {
  return useContext(Ctx).get(demandaId) ?? null;
}

/** O selo "Nova" (cartões e listas). */
export function SeloNova({ demandaId, compacto = false }: { demandaId: string; compacto?: boolean }) {
  const n = useNovidade(demandaId);
  if (!n) return null;
  const frase = fraseDaNovidade(n.motivo, n.porNome);
  // No calendário (espaço curto), só o ponto que pulsa.
  if (compacto) return <span className="ponto-nova" title={frase} aria-label="Demanda nova" />;
  return (
    <span className="selo-nova" title={frase}>
      <span className="selo-nova-brilho" aria-hidden />
      Nova
    </span>
  );
}
