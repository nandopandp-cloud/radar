/**
 * Configuração inicial das permissões da área de documentos (28/11/2026):
 *
 *   Gestores (veem tudo e decidem as permissões): Fernanda, André e a conta
 *     de demonstração (a que o Fernando usa)
 *   Gabrielle Sousa:   CLIENTES › PESSOA JURÍDICA (e tudo dentro), ver e editar
 *   Gabriele Moreira:  … › PESSOA JURÍDICA › DEPARTAMENTO PESSOAL, ver e editar
 *   Sophia:            … › DEPARTAMENTO PESSOAL e DEPARTAMENTO FISCAL, ver e editar
 *
 * As pessoas são achadas pelo nome (sem diferença de caixa ou acento, todas
 * as palavras precisam aparecer) ou, quando o texto tem "@", pelo e-mail. Se um nome não achar ninguém, ou achar mais
 * de uma conta, o script para e não grava nada — aí é só ajustar o nome aqui.
 * Depois disso, as permissões se cuidam pela tela (aba Permissões).
 *
 * Uso (sem --aplicar só mostra o que faria):
 *   DATABASE_URL="<url do Neon>" npm run db:configurar-permissoes-documentos
 *   DATABASE_URL="<url do Neon>" npm run db:configurar-permissoes-documentos -- --aplicar
 *   DATABASE_URL="<url do Neon>" npm run db:configurar-permissoes-documentos -- --listar
 *     (só lista as contas ativas, para conferir como os nomes estão cadastrados)
 */
import { PrismaClient } from '@prisma/client';

if (!process.env.DATABASE_URL?.startsWith('postgres')) {
  console.error('Defina DATABASE_URL com a URL do Neon.');
  process.exit(1);
}
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const APLICAR = process.argv.includes('--aplicar');
const AUTOR = 'Configuração inicial';

const GESTORES = ['Fernanda', 'André', 'demonstracao.perfil@exemplo.com'];

/** Ids fixos da árvore criada pela migration 20261128120000_documentos. */
const LIBERACOES: { pessoa: string; pastas: string[] }[] = [
  // Pedida como "Gabrielle Pereira"; no Radar a conta é Gabrielle Sousa.
  { pessoa: 'Gabrielle Sousa', pastas: ['msa-pj'] },
  // Cadastrada como "Gabriele", com um L só.
  { pessoa: 'Gabriele Moreira', pastas: ['msa-pj-pessoal'] },
  { pessoa: 'Sophia', pastas: ['msa-pj-pessoal', 'msa-pj-fiscal'] },
];

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

async function main() {
  const usuarios = await prisma.usuario.findMany({
    where: { ativo: true },
    select: { id: true, nome: true, email: true, gestorDocumentos: true },
  });

  if (process.argv.includes('--listar')) {
    for (const u of [...usuarios].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))) {
      console.log(`${u.nome} <${u.email}>${u.gestorDocumentos ? ' · gestor' : ''}`);
    }
    return;
  }

  const problemas: string[] = [];
  function acharPessoa(nome: string) {
    const palavras = norm(nome).split(/\s+/);
    const achados = nome.includes('@')
      ? usuarios.filter((u) => u.email.toLowerCase() === nome.toLowerCase())
      : usuarios.filter((u) => {
          const alvo = norm(u.nome).split(/\s+/);
          // Palavra inteira: "Fernando" não pode achar "Fernanda".
          return palavras.every((p) => alvo.includes(p));
        });
    if (achados.length !== 1) {
      problemas.push(
        achados.length === 0
          ? `"${nome}": nenhuma conta ativa com esse nome.`
          : `"${nome}": ${achados.length} contas — ${achados.map((a) => `${a.nome} <${a.email}>`).join(', ')}.`,
      );
      return null;
    }
    return achados[0];
  }

  const gestores = GESTORES.map((g) => [g, acharPessoa(g)] as const);
  const liberacoes = LIBERACOES.map((l) => ({ ...l, usuario: acharPessoa(l.pessoa) }));

  const idsPastas = [...new Set(LIBERACOES.flatMap((l) => l.pastas))];
  const todas = await prisma.pasta.findMany({ select: { id: true, nome: true, paiId: true } });
  const porId = new Map(todas.map((p) => [p.id, p]));
  const caminho = (id: string) => {
    const partes: string[] = [];
    let atual = porId.get(id);
    while (atual) { partes.unshift(atual.nome); atual = atual.paiId ? porId.get(atual.paiId) : undefined; }
    return partes.join(' › ');
  };
  for (const id of idsPastas) {
    if (!porId.has(id)) problemas.push(`Pasta "${id}" não existe mais no Radar.`);
  }

  console.log('Gestores de documentos:');
  for (const [nome, u] of gestores) {
    console.log(`  ${nome.padEnd(18)} → ${u ? `${u.nome} <${u.email}>${u.gestorDocumentos ? ' (já é gestor)' : ''}` : '??'}`);
  }
  console.log('\nLiberações (ver e editar):');
  for (const l of liberacoes) {
    console.log(`  ${l.pessoa.padEnd(18)} → ${l.usuario ? `${l.usuario.nome} <${l.usuario.email}>` : '??'}`);
    for (const id of l.pastas) console.log(`      ${porId.has(id) ? caminho(id) : `?? ${id}`}`);
  }

  if (problemas.length) {
    console.log('\nNada foi gravado. Resolva antes:');
    for (const p of problemas) console.log(`  - ${p}`);
    process.exitCode = 1;
    return;
  }
  if (!APLICAR) {
    console.log('\nNada foi gravado. Para gravar, rode de novo com --aplicar.');
    return;
  }

  await prisma.$transaction([
    prisma.usuario.updateMany({
      where: { id: { in: gestores.map(([, u]) => u!.id) } },
      data: { gestorDocumentos: true },
    }),
    ...liberacoes.flatMap((l) => l.pastas.map((pastaId) =>
      prisma.compartilhamento.upsert({
        where: { usuarioId_pastaId: { usuarioId: l.usuario!.id, pastaId } },
        create: { usuarioId: l.usuario!.id, pastaId, nivel: 'editar', criadoPorNome: AUTOR },
        update: { nivel: 'editar' },
      }),
    )),
  ]);
  console.log('\nPermissões gravadas.');
}

main()
  .catch((e) => { console.error('\nerro:', e.message); process.exit(1); })
  .finally(() => prisma.$disconnect());
