/**
 * Copia para a área de documentos do Radar uma pasta do Google Drive já
 * baixada no computador, mantendo a hierarquia. Os arquivos vão para o R2 e
 * as pastas e documentos viram linhas no banco.
 *
 * Por que de uma pasta local, e não direto do Google: o download é um passo à
 * parte (Google Takeout, Google Drive para computador ou rclone), feito por
 * quem tem acesso ao Drive do cliente. Este script não precisa de credencial
 * do Google, e o mesmo comando serve qualquer que seja a forma de baixar.
 *
 * Funde por nome: se no destino já existir uma pasta com o mesmo nome (sem
 * diferença de caixa ou acento), o conteúdo entra nela em vez de duplicá-la.
 * Pode rodar de novo depois de uma interrupção: arquivo com mesmo nome e
 * tamanho na mesma pasta é pulado.
 *
 * Uso (sem --aplicar só mostra o plano, nada é gravado):
 *   DATABASE_URL="<url do Neon>" npm run db:importar-drive -- --origem "/caminho/Takeout/Drive"
 *   DATABASE_URL="<url do Neon>" npm run db:importar-drive -- --origem "..." --aplicar
 *
 * Opções:
 *   --destino "GRUPO MSA/CONTABILIDADE"  pasta do Radar onde o conteúdo entra
 *                                        (padrão: GRUPO MSA)
 *   --aplicar                            grava de fato
 *
 * As credenciais do R2 vêm do ambiente ou, na falta, do .env.local.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { AwsClient } from 'aws4fetch';

const AUTOR = 'Migração do Google Drive';
const SIMULTANEOS = 4;
/** O tamanho fica numa coluna Int; acima disso o arquivo é listado para tratar à parte. */
const MAXIMO_BYTES = 2_147_483_647;
/** Atalhos do Google Drive para computador: apontam para o Docs/Sheets online, sem conteúdo. */
const ATALHOS_GOOGLE = new Set([
  '.gdoc', '.gsheet', '.gslides', '.gform', '.gdraw', '.gmap', '.gsite', '.gjam', '.gscript',
]);
const IGNORADOS = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini', 'Icon\r']);

/* ── Argumentos e ambiente ─────────────────────────────────────────────── */

function argumento(nome: string): string | null {
  const i = process.argv.indexOf(`--${nome}`);
  return i >= 0 ? process.argv[i + 1] ?? null : null;
}

const ORIGEM = argumento('origem');
const DESTINO = argumento('destino') ?? 'GRUPO MSA';
const APLICAR = process.argv.includes('--aplicar');

/** Lê KEY=valor de um arquivo .env sem sobrescrever o que já está no ambiente. */
function carregarEnv(arquivo: string) {
  if (!existsSync(arquivo)) return;
  for (const linha of readFileSync(arquivo, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(linha);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
carregarEnv(path.join(process.cwd(), '.env.local'));

/* Sem DATABASE_URL no ambiente, o Prisma cairia no .env de dev — o mesmo
 * motivo de scripts/liberar-arquivos-demo.ts exigir a URL explícita. */
if (!process.env.DATABASE_URL?.startsWith('postgres')) {
  console.error('Defina DATABASE_URL com a URL do Neon (veja o cabeçalho do script).');
  process.exit(1);
}
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });

/* ── Regras copiadas de lib/documentos.ts (scripts não resolvem o alias @/) ── */

function mesmoNome(a: string, b: string): boolean {
  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
  return norm(a) === norm(b);
}

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  txt: 'text/plain', rtf: 'application/rtf', xml: 'application/xml', html: 'text/html',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', heic: 'image/heic', bmp: 'image/bmp', tif: 'image/tiff',
  tiff: 'image/tiff', svg: 'image/svg+xml',
  zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed',
  mp4: 'video/mp4', mov: 'video/quicktime', mp3: 'audio/mpeg',
  ofx: 'application/x-ofx',
};
function mimePorNome(nome: string): string {
  const ext = nome.includes('.') ? nome.split('.').pop()!.toLowerCase() : '';
  return MIME[ext] ?? 'application/octet-stream';
}

function legivel(bytes: number): string {
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1).replace('.', ',')} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2).replace('.', ',')} GB`;
}

/* ── R2 ────────────────────────────────────────────────────────────────── */

function conectarR2() {
  const conta = process.env.R2_ACCOUNT_ID?.trim();
  const id = process.env.R2_ACCESS_KEY_ID?.trim();
  const segredo = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = process.env.R2_BUCKET?.trim();
  if (!conta || !id || !segredo || !bucket) {
    throw new Error('Credenciais do R2 ausentes (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET).');
  }
  const cliente = new AwsClient({
    accessKeyId: id, secretAccessKey: segredo, service: 's3', region: 'auto',
  });
  const base = `https://${conta}.r2.cloudflarestorage.com/${bucket}`;
  return async (chave: string, bytes: Buffer, tipo: string) => {
    const url = `${base}/${chave.split('/').map(encodeURIComponent).join('/')}`;
    for (let tentativa = 1; ; tentativa++) {
      const res = await cliente.fetch(url, {
        method: 'PUT',
        headers: { 'content-type': tipo },
        body: new Uint8Array(bytes),
      }).catch((e: Error) => e);
      if (!(res instanceof Error) && res.ok) return;
      if (tentativa >= 3) {
        throw new Error(res instanceof Error ? res.message : `R2 respondeu ${res.status}`);
      }
      await new Promise((r) => setTimeout(r, 2000 * tentativa));
    }
  };
}

/* ── Leitura da pasta local ────────────────────────────────────────────── */

type Arquivo = { caminho: string; relativo: string; pastas: string[]; nome: string; tamanho: number; modificadoEm: Date };

async function varrer(raiz: string) {
  const arquivos: Arquivo[] = [];
  const pastas: string[][] = [];
  const atalhos: string[] = [];

  async function entrar(dir: string, partes: string[]) {
    const itens = await readdir(dir, { withFileTypes: true });
    for (const item of itens.sort((a, b) => a.name.localeCompare(b.name))) {
      if (IGNORADOS.has(item.name) || item.name.startsWith('._')) continue;
      const caminho = path.join(dir, item.name);
      if (item.isDirectory()) {
        pastas.push([...partes, item.name]);
        await entrar(caminho, [...partes, item.name]);
      } else if (item.isFile()) {
        const relativo = [...partes, item.name].join('/');
        if (ATALHOS_GOOGLE.has(path.extname(item.name).toLowerCase())) {
          atalhos.push(relativo);
          continue;
        }
        const info = await stat(caminho);
        arquivos.push({
          caminho, relativo, pastas: partes, nome: item.name.normalize('NFC'),
          tamanho: info.size, modificadoEm: info.mtime,
        });
      }
    }
  }

  await entrar(raiz, []);
  return { arquivos, pastas, atalhos };
}

/* ── Pastas no banco ───────────────────────────────────────────────────── */

type No = { id: string; nome: string; paiId: string | null };

async function main() {
  if (!ORIGEM) {
    console.error('Informe a pasta baixada do Drive: --origem "/caminho/da/pasta"');
    process.exitCode = 1;
    return;
  }
  if (!existsSync(ORIGEM) || !(await stat(ORIGEM)).isDirectory()) {
    console.error(`Pasta não encontrada: ${ORIGEM}`);
    process.exitCode = 1;
    return;
  }

  const todas: No[] = await prisma.pasta.findMany({ select: { id: true, nome: true, paiId: true } });
  const filhaDe = (paiId: string | null, nome: string) =>
    todas.find((p) => p.paiId === paiId && mesmoNome(p.nome, nome)) ?? null;

  // O destino é um caminho de nomes a partir do primeiro nível.
  let destino: No | null = null;
  for (const parte of DESTINO.split('/').map((s) => s.trim()).filter(Boolean)) {
    const prox = filhaDe(destino?.id ?? null, parte);
    if (!prox) {
      console.error(`A pasta "${DESTINO}" não existe no Radar (parou em "${parte}").`);
      process.exitCode = 1;
      return;
    }
    destino = prox;
  }
  if (!destino) {
    console.error('Informe uma pasta de destino.');
    process.exitCode = 1;
    return;
  }

  console.log(`Lendo ${ORIGEM}…`);
  const { arquivos, pastas, atalhos } = await varrer(ORIGEM);
  const grandes = arquivos.filter((a) => a.tamanho > MAXIMO_BYTES);
  const vazios = arquivos.filter((a) => a.tamanho === 0);
  const validos = arquivos.filter((a) => a.tamanho > 0 && a.tamanho <= MAXIMO_BYTES);

  /* Resolve (ou planeja) cada pasta. No ensaio, as novas ganham ids provisórios. */
  const idPorCaminho = new Map<string, string>([['', destino.id]]);
  let novasPastas = 0;
  for (const partes of pastas) {
    const chave = partes.join('/');
    const paiId = idPorCaminho.get(partes.slice(0, -1).join('/'))!;
    const nome = partes.at(-1)!.normalize('NFC').trim();
    const existente = filhaDe(paiId, nome);
    if (existente) { idPorCaminho.set(chave, existente.id); continue; }

    novasPastas++;
    const nova: No = APLICAR
      ? await prisma.pasta.create({
          data: { nome, paiId, criadoPorNome: AUTOR },
          select: { id: true, nome: true, paiId: true },
        })
      : { id: `novo:${chave}`, nome, paiId };
    todas.push(nova);
    idPorCaminho.set(chave, nova.id);
  }

  /* O que já está lá (mesmo nome e tamanho na mesma pasta) é pulado. */
  const idsExistentes = [...new Set(validos.map((a) => idPorCaminho.get(a.pastas.join('/'))!))]
    .filter((id) => !id.startsWith('novo:'));
  const jaNoRadar = new Set(
    (await prisma.documento.findMany({
      where: { pastaId: { in: idsExistentes } },
      select: { pastaId: true, nome: true, tamanho: true },
    })).map((d) => `${d.pastaId}|${d.nome}|${d.tamanho}`),
  );
  const pendentes = validos.filter((a) => {
    const pastaId = idPorCaminho.get(a.pastas.join('/'))!;
    return !jaNoRadar.has(`${pastaId}|${a.nome}|${a.tamanho}`);
  });
  const bytesPendentes = pendentes.reduce((s, a) => s + a.tamanho, 0);

  console.log('');
  console.log(`Destino no Radar:   ${DESTINO}`);
  console.log(`Pastas encontradas: ${pastas.length} (${novasPastas} novas, as outras já existem e são reaproveitadas)`);
  console.log(`Arquivos:           ${arquivos.length}`);
  console.log(`  a enviar:         ${pendentes.length} (${legivel(bytesPendentes)})`);
  console.log(`  já no Radar:      ${validos.length - pendentes.length}`);
  if (vazios.length) console.log(`  vazios (pulados): ${vazios.length}`);
  if (grandes.length) {
    console.log(`  acima de 2 GB (pulados, tratar à parte): ${grandes.length}`);
    for (const g of grandes) console.log(`    - ${g.relativo} (${legivel(g.tamanho)})`);
  }
  if (atalhos.length) {
    console.log(`  atalhos do Google sem conteúdo (pulados): ${atalhos.length}`);
    console.log('    Docs/Planilhas/Apresentações nativos do Google precisam ser baixados já');
    console.log('    convertidos (o Google Takeout e o rclone fazem isso).');
    for (const a of atalhos.slice(0, 15)) console.log(`    - ${a}`);
    if (atalhos.length > 15) console.log(`    … e mais ${atalhos.length - 15}`);
  }

  if (!APLICAR) {
    console.log('\nNada foi gravado. Para importar de fato, rode de novo com --aplicar.');
    return;
  }
  if (pendentes.length === 0) {
    console.log('\nNada a enviar.');
    return;
  }

  const enviar = conectarR2();
  let feitos = 0;
  let bytesFeitos = 0;
  const falhas: string[] = [];
  const inicio = Date.now();

  let proximo = 0;
  async function trabalhar() {
    while (proximo < pendentes.length) {
      const a = pendentes[proximo++];
      const pastaId = idPorCaminho.get(a.pastas.join('/'))!;
      const chave = `documentos/drive/${randomUUID()}`;
      const tipo = mimePorNome(a.nome);
      try {
        await enviar(chave, await readFile(a.caminho), tipo);
        await prisma.documento.create({
          data: {
            pastaId, nome: a.nome, tipo, tamanho: a.tamanho, chave, origem: 'drive',
            autorNome: AUTOR, modificadoEm: a.modificadoEm,
          },
        });
        feitos++;
        bytesFeitos += a.tamanho;
        const pct = ((bytesFeitos / bytesPendentes) * 100).toFixed(1);
        console.log(`[${feitos}/${pendentes.length} · ${pct}%] ${a.relativo}`);
      } catch (e) {
        falhas.push(`${a.relativo}: ${(e as Error).message}`);
        console.error(`  ✗ ${a.relativo}: ${(e as Error).message}`);
      }
    }
  }
  await Promise.all(Array.from({ length: SIMULTANEOS }, trabalhar));

  const minutos = ((Date.now() - inicio) / 60000).toFixed(1);
  console.log(`\n${feitos} arquivo(s) importado(s), ${legivel(bytesFeitos)} em ${minutos} min.`);
  if (falhas.length) {
    console.log(`${falhas.length} falha(s) — rode o mesmo comando de novo para tentar só elas:`);
    for (const f of falhas) console.log(`  - ${f}`);
    process.exitCode = 1;
  }
}

main()
  .catch((e) => { console.error('\nerro:', e.message); process.exit(1); })
  .finally(() => prisma.$disconnect());
