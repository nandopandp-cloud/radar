import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { maquinaDoAgente, normalizarCodigo, novoTokenAgente, politicaDaMaquina, sha256 } from '@/lib/vpn-servidor';

export const dynamic = 'force-dynamic';

const texto = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/**
 * Instalação: o instalador manda o código que o André gerou no Radar (vale
 * 24 h, uso único) e o nome do computador. Volta o token da máquina — que só
 * fica nela; aqui guardamos o hash — e a primeira política.
 */
export async function POST(req: Request) {
  const corpo = await req.json().catch(() => null);
  const codigo = normalizarCodigo(corpo?.codigo);
  const nome = texto(corpo?.nome, 80);
  if (codigo.length !== 8 || !nome) return NextResponse.json({ erro: 'Informe o código de instalação e o nome da máquina.' }, { status: 400 });

  const pareamento = await prisma.vpnPareamento.findUnique({ where: { codigoHash: sha256(codigo) } });
  if (!pareamento || pareamento.usadoEm || pareamento.expiraEm < new Date()) {
    // Um pouco de espera em cada erro: tentar códigos ao acaso fica inviável.
    await new Promise((r) => setTimeout(r, 1200));
    return NextResponse.json({ erro: 'Código inválido ou vencido. Gere outro no Radar (módulo VPN).' }, { status: 400 });
  }
  const token = novoTokenAgente();
  const usado = await prisma.vpnPareamento.updateMany({
    where: { id: pareamento.id, usadoEm: null },
    data: { usadoEm: new Date() },
  });
  if (usado.count === 0) return NextResponse.json({ erro: 'Este código acabou de ser usado.' }, { status: 409 });

  await prisma.vpnMaquina.create({
    data: {
      usuarioId: pareamento.usuarioId,
      nome,
      windows: texto(corpo?.windows, 120) || null,
      versaoAgente: texto(corpo?.versao, 30) || null,
      tokenHash: sha256(token),
      ultimoSinal: new Date(),
    },
  });
  const m = await maquinaDoAgente(new Request('http://x', { headers: { authorization: `Bearer ${token}` } }));
  if (!m) return NextResponse.json({ erro: 'A conta deste colaborador está desativada.' }, { status: 409 });
  return NextResponse.json({ token, politica: { agora: new Date().toISOString(), ...(await politicaDaMaquina(m)) } }, { status: 201 });
}
