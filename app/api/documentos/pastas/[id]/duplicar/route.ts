import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { nomeDeCopia } from '@/lib/documentos';
import {
  acessoADocumentos, idsDaSubarvore, negado, nomeOcupado, podeAlterarPasta,
} from '@/lib/documentos-servidor';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

/** Acima disso a cópia vira uma operação longa demais para uma requisição. */
const MAXIMO_ITENS = 5000;

/**
 * Duplica a pasta com tudo o que há dentro, ao lado da original, como
 * "NOME (cópia)". Os arquivos não são copiados no R2: as linhas novas apontam
 * para os mesmos objetos, que só saem do bucket quando nenhuma os usa. Por
 * isso a cópia é instantânea e não ocupa espaço. Compartilhamentos não vêm junto.
 */
export async function POST(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });
  // A cópia nasce ao lado da original: quem não pode mexer na pasta liberada
  // (a raiz do que recebeu) também não pode criar coisas ao lado dela.
  if (!(await podeAlterarPasta(check, id))) {
    const n = negado();
    return NextResponse.json({ erro: n.erro }, { status: n.codigo });
  }

  const original = await prisma.pasta.findUnique({
    where: { id },
    select: { nome: true, paiId: true },
  });
  if (!original) return NextResponse.json({ erro: 'Pasta não encontrada.' }, { status: 404 });

  const ids = await idsDaSubarvore(id);
  const [pastas, documentos] = await Promise.all([
    prisma.pasta.findMany({
      where: { id: { in: ids } },
      select: { id: true, nome: true, paiId: true, cor: true, emoji: true },
    }),
    prisma.documento.findMany({
      where: { pastaId: { in: ids } },
      select: {
        pastaId: true, nome: true, tipo: true, tamanho: true, chave: true, origem: true,
        autorNome: true, modificadoEm: true,
      },
    }),
  ]);

  if (pastas.length + documentos.length > MAXIMO_ITENS) {
    return NextResponse.json(
      {
        erro: `Esta pasta tem ${pastas.length + documentos.length} itens, mais do que dá para duplicar de uma vez (${MAXIMO_ITENS}). Duplique as subpastas separadamente.`,
      },
      { status: 400 },
    );
  }

  let n = 1;
  let nome = nomeDeCopia(original.nome, false, n);
  while (await nomeOcupado(original.paiId, nome)) nome = nomeDeCopia(original.nome, false, ++n);

  // Ids novos já definidos aqui, para os filhos apontarem para o pai certo.
  const novoId = new Map(pastas.map((p) => [p.id, randomUUID()]));
  const porId = new Map(pastas.map((p) => [p.id, p]));
  // `ids` vem em ordem de nível (pai antes de filho), o que a chave estrangeira exige.
  const linhasPastas = ids.map((velho) => {
    const p = porId.get(velho)!;
    return {
      id: novoId.get(velho)!,
      nome: velho === id ? nome : p.nome,
      paiId: velho === id ? original.paiId : novoId.get(p.paiId!)!,
      cor: p.cor,
      emoji: p.emoji,
      criadoPorNome: check.sessao.nome,
    };
  });

  await prisma.$transaction(async (tx) => {
    for (let i = 0; i < linhasPastas.length; i += 1000) {
      await tx.pasta.createMany({ data: linhasPastas.slice(i, i + 1000) });
    }
    for (let i = 0; i < documentos.length; i += 1000) {
      await tx.documento.createMany({
        data: documentos.slice(i, i + 1000).map((d) => ({
          ...d,
          pastaId: novoId.get(d.pastaId)!,
          autorId: null,
        })),
      });
    }
  }, { timeout: 55_000 });

  return NextResponse.json(
    { id: novoId.get(id), nome, pastas: linhasPastas.length, arquivos: documentos.length },
    { status: 201 },
  );
}
