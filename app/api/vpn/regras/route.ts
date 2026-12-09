import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { limparDominio } from '@/lib/vpn';
import { acessoVpn, negadoVpn } from '@/lib/vpn-servidor';

export const dynamic = 'force-dynamic';

/** Libera ou bloqueia um site, para um perfil ou para todos ({ dominio, acao, perfilId|null }). */
export async function POST(req: Request) {
  const a = await acessoVpn();
  if ('erro' in a) return negadoVpn(a);
  const corpo = await req.json().catch(() => null);
  const dominio = limparDominio(corpo?.dominio);
  const acao = corpo?.acao === 'bloquear' ? 'bloquear' : corpo?.acao === 'liberar' ? 'liberar' : null;
  if (!dominio) return NextResponse.json({ erro: 'Digite um site válido (ex.: exemplo.com.br).' }, { status: 400 });
  if (!acao) return NextResponse.json({ erro: 'Escolha liberar ou bloquear.' }, { status: 400 });
  const perfilId = typeof corpo?.perfilId === 'string' ? corpo.perfilId : null;
  if (perfilId && !(await prisma.vpnPerfil.findUnique({ where: { id: perfilId }, select: { id: true } }))) {
    return NextResponse.json({ erro: 'Perfil não encontrado.' }, { status: 404 });
  }
  const observacao = typeof corpo?.observacao === 'string' ? corpo.observacao.trim().slice(0, 200) || null : null;
  // Uma regra por site em cada perfil: repetir troca a ação.
  const existente = await prisma.vpnRegra.findFirst({ where: { perfilId, dominio }, select: { id: true } });
  const r = existente
    ? await prisma.vpnRegra.update({ where: { id: existente.id }, data: { acao, observacao, criadoPorNome: a.sessao.nome, criadoEm: new Date() } })
    : await prisma.vpnRegra.create({ data: { perfilId, dominio, acao, observacao, criadoPorNome: a.sessao.nome } });
  return NextResponse.json({ id: r.id, dominio }, { status: existente ? 200 : 201 });
}
