import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { acessoDeGestor, idsDaSubarvore } from '@/lib/documentos-servidor';

export const dynamic = 'force-dynamic';

/**
 * Libera para uma pessoa só algumas subpastas de uma pasta:
 * { usuarioId, entradaId, pastaIds, nivel }.
 *
 * A pasta de entrada (ex.: CLIENTES) vira "passagem" — a pessoa entra nela e
 * vê só as subpastas escolhidas, cada uma liberada no nível pedido. Substitui
 * a seleção anterior dentro dessa entrada: o que não estiver em pastaIds sai.
 * Lista vazia retira a entrada inteira.
 */
export async function PUT(req: Request) {
  const check = await acessoDeGestor();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const corpo = await req.json().catch(() => null);
  const usuarioId = typeof corpo?.usuarioId === 'string' ? corpo.usuarioId : '';
  const entradaId = typeof corpo?.entradaId === 'string' ? corpo.entradaId : '';
  const nivel = corpo?.nivel === 'ver' ? 'ver' : 'editar';
  const pedidas: string[] = Array.isArray(corpo?.pastaIds)
    ? corpo.pastaIds.filter((x: unknown): x is string => typeof x === 'string')
    : [];

  const usuario = await prisma.usuario.findFirst({ where: { id: usuarioId, ativo: true }, select: { id: true } });
  if (!usuario) return NextResponse.json({ erro: 'Pessoa não encontrada.' }, { status: 404 });
  if (!(await prisma.pasta.findUnique({ where: { id: entradaId }, select: { id: true } }))) {
    return NextResponse.json({ erro: 'Pasta não encontrada.' }, { status: 404 });
  }

  const dentro = new Set((await idsDaSubarvore(entradaId)).filter((p) => p !== entradaId));
  const fora = pedidas.filter((p) => !dentro.has(p));
  if (fora.length) {
    return NextResponse.json({ erro: 'Só dá para escolher pastas que estão dentro da pasta de entrada.' }, { status: 400 });
  }
  // Uma pasta escolhida já leva tudo o que tem dentro: tira as que estão
  // abaixo de outra escolhida, para não guardar a mesma coisa duas vezes.
  const escolhidas = new Set(pedidas);
  const pais = await prisma.pasta.findMany({ where: { id: { in: [...dentro] } }, select: { id: true, paiId: true } });
  const paiDe = new Map(pais.map((p) => [p.id, p.paiId]));
  const coberta = (id: string) => {
    let atual = paiDe.get(id) ?? null;
    while (atual && atual !== entradaId) {
      if (escolhidas.has(atual)) return true;
      atual = paiDe.get(atual) ?? null;
    }
    return false;
  };
  const finais = [...escolhidas].filter((id) => !coberta(id));

  await prisma.$transaction(async (tx) => {
    // Tudo o que a pessoa tinha dentro da entrada é refeito pela nova seleção.
    await tx.compartilhamento.deleteMany({ where: { usuarioId, pastaId: { in: [...dentro] } } });
    if (finais.length === 0) {
      await tx.compartilhamento.deleteMany({ where: { usuarioId, pastaId: entradaId } });
      return;
    }
    await tx.compartilhamento.upsert({
      where: { usuarioId_pastaId: { usuarioId, pastaId: entradaId } },
      create: { usuarioId, pastaId: entradaId, nivel: 'passagem', criadoPorNome: check.sessao.nome },
      // Se a entrada estava liberada por inteiro, passa a mostrar só as escolhidas.
      update: { nivel: 'passagem' },
    });
    await tx.compartilhamento.createMany({
      data: finais.map((pastaId) => ({ usuarioId, pastaId, nivel, criadoPorNome: check.sessao.nome })),
    });
  });

  return NextResponse.json({ ok: true, subpastas: finais.length });
}
