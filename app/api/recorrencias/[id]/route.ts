import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { sessaoAtual } from '@/lib/auth';
import { diaParaDate } from '@/lib/datas';
import { ehPrioridade } from '@/lib/dominio';
import { lerRegra, validarRegra } from '@/lib/recorrencia';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** Mesma regra das demandas: analista mexe no que é dele, admin em tudo. */
async function permitido(id: string) {
  const sessao = await sessaoAtual();
  if (!sessao) return { erro: 'Não autenticado.', codigo: 401 as const };

  const regra = await prisma.recorrencia.findUnique({
    where: { id },
    select: { autorId: true },
  });
  if (!regra) return { erro: 'Recorrência não encontrada.', codigo: 404 as const };

  if (sessao.perfil !== 'ADMIN' && regra.autorId !== sessao.sub) {
    return { erro: 'Esta recorrência não é sua.', codigo: 403 as const };
  }
  return { ok: true as const, sessao };
}

/**
 * Pausa/retoma (`ativa`) ou edita a série inteira: molde e regra. A edição vale
 * para as ocorrências que ainda vão nascer — as demandas já criadas ficam como
 * estão, e o cron segue do dia seguinte à última geração, sem duplicar nada.
 */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await permitido(id);
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const corpo = await req.json().catch(() => null);
  if (!corpo) return NextResponse.json({ erro: 'JSON inválido.' }, { status: 400 });

  const dados: Record<string, unknown> = {};
  if (typeof corpo.ativa === 'boolean') dados.ativa = corpo.ativa;

  if (corpo.titulo !== undefined) {
    const titulo = String(corpo.titulo ?? '').trim();
    if (!titulo) return NextResponse.json({ erro: 'Informe o título da demanda.' }, { status: 400 });
    dados.titulo = titulo;
  }
  if (corpo.descricao !== undefined) dados.descricao = String(corpo.descricao ?? '').trim() || null;
  if (corpo.categoria !== undefined) dados.categoria = String(corpo.categoria ?? '').trim() || null;
  if (corpo.prioridade !== undefined) {
    if (!ehPrioridade(corpo.prioridade)) {
      return NextResponse.json({ erro: 'Prioridade inválida.' }, { status: 400 });
    }
    dados.prioridade = corpo.prioridade;
  }
  // Só admin passa a série para outra pessoa, como na criação.
  if (check.sessao.perfil === 'ADMIN' && typeof corpo.autorId === 'string' && corpo.autorId) {
    dados.autorId = corpo.autorId;
  }

  // A regra vem sempre inteira da tela: com `frequencia`, valida e troca tudo.
  if (corpo.frequencia !== undefined) {
    const regra = lerRegra(corpo);
    const valida = validarRegra(regra);
    if (!valida.ok) return NextResponse.json({ erro: valida.erro }, { status: 400 });
    Object.assign(dados, {
      frequencia: regra.frequencia,
      intervalo: regra.intervalo,
      diasSemana: regra.diasSemana,
      diaDoMes: regra.diaDoMes,
      apenasDiasUteis: regra.apenasDiasUteis,
      inicio: diaParaDate(regra.inicio),
      fim: regra.fim ? diaParaDate(regra.fim) : null,
      maximo: regra.maximo,
    });
  }

  if (Object.keys(dados).length === 0) {
    return NextResponse.json({ erro: 'Nada para atualizar.' }, { status: 400 });
  }

  const regra = await prisma.recorrencia.update({ where: { id }, data: dados });
  return NextResponse.json(regra);
}

/**
 * Apaga a regra. As demandas já criadas ficam — o vínculo é SetNull, então o
 * histórico do time continua intacto.
 */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await permitido(id);
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  await prisma.recorrencia.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
