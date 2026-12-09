import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ehTipoEventoVpn } from '@/lib/vpn';
import { AGENTE_NAO_AUTORIZADO, ehAlerta, maquinaDoAgente, negadoVpn } from '@/lib/vpn-servidor';

export const dynamic = 'force-dynamic';

const MAXIMO_POR_ENVIO = 200;

/**
 * O registro de uso que o agente juntou (ligou, entrou, bloqueou a tela,
 * desligou…). Sem internet ele guarda e manda depois, por isso vem em lote.
 * `id` vem do agente: reenviar o mesmo lote não duplica nada.
 */
export async function POST(req: Request) {
  const m = await maquinaDoAgente(req);
  if (!m) return negadoVpn(AGENTE_NAO_AUTORIZADO);
  const corpo = await req.json().catch(() => null);
  const lista: unknown[] = Array.isArray(corpo?.eventos) ? corpo.eventos.slice(0, MAXIMO_POR_ENVIO) : [];

  const agora = Date.now();
  const validos = lista.flatMap((e) => {
    const ev = e as { id?: unknown; tipo?: unknown; em?: unknown; detalhe?: unknown };
    const em = typeof ev.em === 'string' ? new Date(ev.em) : null;
    if (!ehTipoEventoVpn(ev.tipo) || !em || Number.isNaN(em.getTime())) return [];
    // Nem do futuro, nem de mais de 60 dias atrás.
    if (em.getTime() > agora + 5 * 60_000 || em.getTime() < agora - 60 * 86400_000) return [];
    const id = typeof ev.id === 'string' && /^[A-Za-z0-9_-]{8,40}$/.test(ev.id) ? `vpn_ev_${ev.id}` : undefined;
    const detalhe = ev.detalhe && typeof ev.detalhe === 'object' && JSON.stringify(ev.detalhe).length <= 2000 ? ev.detalhe : undefined;
    return [{
      ...(id ? { id } : {}), maquinaId: m.id, usuarioId: m.usuario.id, tipo: ev.tipo, em,
      alerta: ehAlerta(ev.tipo), ...(detalhe ? { detalhe: detalhe as object } : {}),
    }];
  });
  if (validos.length > 0) await prisma.vpnEvento.createMany({ data: validos, skipDuplicates: true });
  return NextResponse.json({ recebidos: validos.length });
}
