import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { AGENTE_NAO_AUTORIZADO, maquinaDoAgente, negadoVpn, politicaDaMaquina } from '@/lib/vpn-servidor';

export const dynamic = 'force-dynamic';

/**
 * O agente pergunta a cada minuto: é também o "estou vivo" da máquina. Volta
 * a política (ou 304, se nada mudou) e sempre a hora do Radar — é ela que o
 * agente usa, e não o relógio da máquina.
 */
export async function GET(req: Request) {
  const m = await maquinaDoAgente(req);
  if (!m) return negadoVpn(AGENTE_NAO_AUTORIZADO);

  const versaoAgente = req.headers.get('x-radar-vpn-versao')?.slice(0, 30) || null;
  // Sinal de vida: grava no máximo a cada ~50 s (poupa escrita no banco).
  if (!m.ultimoSinal || Date.now() - m.ultimoSinal.getTime() > 50_000 || (versaoAgente && versaoAgente !== m.versaoAgente)) {
    await prisma.vpnMaquina.update({
      where: { id: m.id },
      data: { ultimoSinal: new Date(), ...(versaoAgente ? { versaoAgente } : {}) },
    });
  }

  const politica = await politicaDaMaquina(m);
  const etag = `"${politica.versao}"`;
  const cabecalhos = { etag, 'cache-control': 'no-store', 'x-radar-agora': new Date().toISOString() };
  if (req.headers.get('if-none-match') === etag) return new NextResponse(null, { status: 304, headers: cabecalhos });
  return NextResponse.json({ agora: new Date().toISOString(), ...politica }, { headers: cabecalhos });
}
