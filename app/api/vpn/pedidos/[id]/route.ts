import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { acessoVpn, configVpn, hojeAs, negadoVpn } from '@/lib/vpn-servidor';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/**
 * Responde a um pedido: { decisao: 'aprovar' | 'recusar' }.
 * Site aprovado vira regra de liberar — para o perfil da pessoa (escopo
 * 'perfil', o normal) ou para todos ('todos'). Tempo aprovado vira liberação
 * até o fim do expediente + os minutos pedidos (ou o horário que o André escolher em `ate`).
 */
export async function POST(req: Request, { params }: Ctx) {
  const a = await acessoVpn();
  if ('erro' in a) return negadoVpn(a);
  const { id } = await params;
  const corpo = await req.json().catch(() => null);
  const decisao = corpo?.decisao === 'aprovar' ? 'aprovar' : corpo?.decisao === 'recusar' ? 'recusar' : null;
  if (!decisao) return NextResponse.json({ erro: 'Decisão inválida.' }, { status: 400 });

  const p = await prisma.vpnPedido.findUnique({
    where: { id },
    include: { usuario: { select: { id: true, nome: true, vpnPerfilId: true } } },
  });
  if (!p) return NextResponse.json({ erro: 'Pedido não encontrado.' }, { status: 404 });
  if (p.status !== 'pendente') return NextResponse.json({ erro: 'Este pedido já foi respondido.' }, { status: 409 });

  await prisma.$transaction(async (tx) => {
    if (decisao === 'aprovar' && p.tipo === 'site' && p.dominio) {
      const perfilId = corpo?.escopo === 'todos'
        ? null
        : p.usuario.vpnPerfilId ?? (await tx.vpnPerfil.findFirst({ where: { padrao: true }, select: { id: true } }))?.id ?? null;
      const existente = await tx.vpnRegra.findFirst({ where: { perfilId, dominio: p.dominio }, select: { id: true } });
      const dados = { acao: 'liberar', observacao: `Pedido de ${p.usuario.nome}`, criadoPorNome: a.sessao.nome };
      if (existente) await tx.vpnRegra.update({ where: { id: existente.id }, data: dados });
      else await tx.vpnRegra.create({ data: { perfilId, dominio: p.dominio, ...dados } });
    }
    if (decisao === 'aprovar' && p.tipo === 'tempo') {
      const escolhido = typeof corpo?.ate === 'string' ? new Date(corpo.ate) : null;
      const fim = hojeAs((await configVpn()).fim);
      const base = Math.max(Date.now(), fim.getTime());
      const ate = escolhido && !Number.isNaN(escolhido.getTime()) && escolhido.getTime() > Date.now()
        ? escolhido
        : new Date(base + (p.minutos ?? 30) * 60_000);
      await tx.vpnLiberacaoHorario.create({ data: { usuarioId: p.usuarioId, ate, criadoPorNome: a.sessao.nome } });
    }
    await tx.vpnPedido.update({
      where: { id },
      data: { status: decisao === 'aprovar' ? 'aprovado' : 'recusado', respondidoPorNome: a.sessao.nome, respondidoEm: new Date() },
    });
  });
  return NextResponse.json({ ok: true });
}
