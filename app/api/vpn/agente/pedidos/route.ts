import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { limparDominio, OPCOES_MAIS_TEMPO } from '@/lib/vpn';
import { AGENTE_NAO_AUTORIZADO, maquinaDoAgente, negadoVpn } from '@/lib/vpn-servidor';

export const dynamic = 'force-dynamic';

/**
 * Pedidos do colaborador, feitos na máquina: liberar um site (botão da página
 * de bloqueio) ou mais tempo antes do desligamento (aviso das 18:00). Caem no
 * módulo VPN do André. Pedido igual ainda pendente não se repete.
 */
export async function POST(req: Request) {
  const m = await maquinaDoAgente(req);
  if (!m) return negadoVpn(AGENTE_NAO_AUTORIZADO);
  const corpo = await req.json().catch(() => null);
  const motivo = typeof corpo?.motivo === 'string' ? corpo.motivo.trim().slice(0, 300) || null : null;

  let dados: { tipo: 'site' | 'tempo'; dominio?: string; minutos?: number };
  if (corpo?.tipo === 'site') {
    const dominio = limparDominio(corpo.dominio);
    if (!dominio) return NextResponse.json({ erro: 'Site inválido.' }, { status: 400 });
    dados = { tipo: 'site', dominio };
  } else if (corpo?.tipo === 'tempo') {
    const minutos = Number(corpo.minutos);
    if (!(OPCOES_MAIS_TEMPO as readonly number[]).includes(minutos)) return NextResponse.json({ erro: 'Tempo inválido.' }, { status: 400 });
    dados = { tipo: 'tempo', minutos };
  } else {
    return NextResponse.json({ erro: 'Pedido inválido.' }, { status: 400 });
  }

  const repetido = await prisma.vpnPedido.findFirst({
    where: { usuarioId: m.usuario.id, status: 'pendente', tipo: dados.tipo, ...(dados.dominio ? { dominio: dados.dominio } : {}) },
    select: { id: true },
  });
  if (repetido) return NextResponse.json({ id: repetido.id, repetido: true });
  const p = await prisma.vpnPedido.create({
    data: { ...dados, motivo, maquinaId: m.id, usuarioId: m.usuario.id },
    select: { id: true },
  });
  return NextResponse.json({ id: p.id }, { status: 201 });
}
