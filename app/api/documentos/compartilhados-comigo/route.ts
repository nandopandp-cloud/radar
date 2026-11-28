import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import type { CompartilhadoComigo } from '@/lib/documentos';
import { acessoADocumentos, paraUI, SELECT_DOCUMENTO } from '@/lib/documentos-servidor';

export const dynamic = 'force-dynamic';

/**
 * A aba "Compartilhados comigo": as pastas e os arquivos que alguém
 * compartilhou com a pessoa, do mais recente ao mais antigo, com quem
 * compartilhou. Vale nos dois modos — para quem tem a área inteira, é a
 * caixa de entrada do que os colegas indicaram.
 */
export async function GET() {
  const check = await acessoADocumentos();
  if ('erro' in check) return NextResponse.json({ erro: check.erro }, { status: check.codigo });

  const itens = await prisma.compartilhamento.findMany({
    where: { usuarioId: check.sessao.sub },
    orderBy: { criadoEm: 'desc' },
    select: {
      criadoPorNome: true,
      criadoEm: true,
      pasta: {
        select: {
          id: true, nome: true, paiId: true, cor: true, emoji: true, criadoPorNome: true,
          criadoEm: true, atualizadoEm: true, _count: { select: { documentos: true } },
        },
      },
      documento: { select: SELECT_DOCUMENTO },
    },
  });

  const completo = check.modo === 'completo';
  const lista: CompartilhadoComigo[] = itens.flatMap((i): CompartilhadoComigo[] => {
    const base = { por: i.criadoPorNome, em: i.criadoEm.toISOString() };
    if (i.pasta) {
      const { _count, ...p } = i.pasta;
      return [{
        tipo: 'pasta',
        ...base,
        pasta: {
          ...p,
          // Quem só recebeu compartilhamentos vê a pasta como raiz, sem o lugar original.
          paiId: completo ? p.paiId : null,
          arquivos: _count.documentos,
          compartilhadaCom: 0,
          editavel: !check.escopo || check.escopo.editaveis.has(p.id),
          raiz: Boolean(check.escopo?.raizes.has(p.id)),
          criadoEm: p.criadoEm.toISOString(),
          atualizadoEm: p.atualizadoEm.toISOString(),
        },
      }];
    }
    if (i.documento) {
      return [{ tipo: 'documento', ...base, documento: { ...paraUI(i.documento), compartilhadoCom: 0 } }];
    }
    return [];
  });

  return NextResponse.json(lista);
}
