/**
 * Importação direto do Google Drive, feita no navegador de quem importa.
 *
 * A pessoa entra com a conta Google (janela do próprio Google), escolhe
 * arquivos e pastas no seletor do Google (Picker) e o navegador baixa cada um
 * pela API do Drive, com o token dela. Documentos, Planilhas e Apresentações
 * do Google não são arquivos — são convertidos para .docx, .xlsx e .pptx. Os
 * bytes não passam pelo servidor do Radar: seguem o mesmo caminho de um
 * upload comum, direto para o R2.
 *
 * Precisa de NEXT_PUBLIC_GOOGLE_CLIENT_ID (login e download). O seletor do
 * Google precisa também de NEXT_PUBLIC_GOOGLE_API_KEY. Ver docs/google-drive.md.
 * Sem o ID do cliente, a tela explica como trazer os arquivos de outra forma.
 *
 * Só roda no navegador.
 */
import type { Envio, ItemEnvio } from '@/lib/envio-pastas';

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? '';
const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_API_KEY ?? '';
/** Número do projeto no Google Cloud; opcional, ajuda o Picker a liberar os arquivos escolhidos. */
const APP_ID = process.env.NEXT_PUBLIC_GOOGLE_APP_ID ?? '';

/**
 * Leitura de tudo a que a pessoa tem acesso (para descer em pastas e abrir
 * links) e escrita só nos arquivos que o próprio Radar cria no Drive dela —
 * as cópias temporárias de "Editar no Google".
 */
const ESCOPO = 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3';

/** Login e download: basta para links arrastados do Drive e atalhos .gdoc. */
export const googleConfigurado = Boolean(CLIENT_ID);
/** O seletor do Google (botão "Importar do Google Drive") exige também a chave de API. */
export const seletorConfigurado = Boolean(CLIENT_ID && API_KEY);

const PASTA = 'application/vnd.google-apps.folder';
const ATALHO = 'application/vnd.google-apps.shortcut';

/** Formatos nativos do Google e o arquivo do Office em que cada um vira. */
const EXPORTAR: Record<string, { mime: string; ext: string }> = {
  'application/vnd.google-apps.document': {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: 'docx',
  },
  'application/vnd.google-apps.spreadsheet': {
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx',
  },
  'application/vnd.google-apps.presentation': {
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ext: 'pptx',
  },
  'application/vnd.google-apps.drawing': { mime: 'application/pdf', ext: 'pdf' },
};

/** Extensões dos atalhos que o "Google Drive para computador" cria no lugar dos nativos. */
const ATALHOS_DE_COMPUTADOR = /\.(gdoc|gsheet|gslides|gdraw|gform|gmap|gsite|gjam|gscript|glink)$/i;

export function ehAtalhoDoGoogle(nome: string): boolean {
  return ATALHOS_DE_COMPUTADOR.test(nome);
}

/* ── Login ─────────────────────────────────────────────────────────────── */

type GoogleGlobal = {
  accounts: {
    oauth2: {
      initTokenClient: (cfg: {
        client_id: string;
        scope: string;
        callback: (r: { access_token?: string; expires_in?: number; error?: string }) => void;
        error_callback?: (e: { type?: string }) => void;
      }) => { requestAccessToken: (o?: { prompt?: string }) => void };
    };
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  picker: any;
};

declare global {
  interface Window {
    google?: GoogleGlobal;
    gapi?: { load: (lib: string, cb: () => void) => void };
  }
}

const scripts = new Map<string, Promise<void>>();
export function carregarScript(src: string): Promise<void> {
  if (!scripts.has(src)) {
    scripts.set(src, new Promise((ok, erro) => {
      const tag = document.createElement('script');
      tag.src = src;
      tag.async = true;
      tag.onload = () => ok();
      tag.onerror = () => {
        scripts.delete(src);
        erro(new Error('Não foi possível falar com o Google. Confira a conexão e tente de novo.'));
      };
      document.head.appendChild(tag);
    }));
  }
  return scripts.get(src)!;
}

type Token = { valor: string; expira: number };

/**
 * O token fica também na sessão da aba: recarregar o Radar ou navegar dentro
 * dele não pede login de novo enquanto o token vale (cerca de 1 hora). Fechar
 * a aba apaga.
 */
const CHAVE_SESSAO = 'radar:google-token';

function lerTokenGuardado(): Token | null {
  try {
    const t = JSON.parse(sessionStorage.getItem(CHAVE_SESSAO) ?? 'null') as Token | null;
    return t && typeof t.valor === 'string' && typeof t.expira === 'number' ? t : null;
  } catch {
    return null;
  }
}

function esquecerToken(): void {
  token = null;
  try { sessionStorage.removeItem(CHAVE_SESSAO); } catch { /* nada a apagar */ }
}

function guardarToken(t: Token): void {
  try { sessionStorage.setItem(CHAVE_SESSAO, JSON.stringify(t)); } catch { /* sem armazenamento: fica só na memória */ }
}

let token: Token | null = typeof window === 'undefined' ? null : lerTokenGuardado();

/**
 * Carrega o script de login do Google antes de qualquer clique. A janela de
 * login só não é bloqueada se abrir logo no clique — sem esperar download.
 */
export function prepararGoogle(): void {
  if (googleConfigurado) void carregarScript('https://accounts.google.com/gsi/client').catch(() => {});
}

/** O token ainda válido, sem abrir janela nenhuma — para o sincronizador em segundo plano. */
export function tokenAtual(): string | null {
  return token && token.expira > Date.now() + 60_000 ? token.valor : null;
}

/**
 * Token de acesso ao Drive da pessoa. Na primeira vez abre a janela de login
 * do Google; depois, reaproveita enquanto vale (cerca de 1 hora).
 */
export async function entrarNoGoogle(): Promise<string> {
  if (!googleConfigurado) throw new Error('A importação do Google Drive ainda não foi configurada.');
  if (token && token.expira > Date.now() + 60_000) return token.valor;
  await carregarScript('https://accounts.google.com/gsi/client');
  const google = window.google!;
  return new Promise((ok, erro) => {
    const cliente = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: ESCOPO,
      callback: (r) => {
        if (!r.access_token) {
          erro(new Error(r.error === 'access_denied'
            ? 'O acesso ao Google Drive não foi autorizado.'
            : 'Não foi possível entrar no Google.'));
          return;
        }
        token = { valor: r.access_token, expira: Date.now() + (r.expires_in ?? 3600) * 1000 };
        guardarToken(token);
        ok(r.access_token);
      },
      error_callback: (e) => erro(new Error(e.type === 'popup_closed'
        ? 'A janela do Google foi fechada antes de terminar.'
        : e.type === 'popup_failed_to_open'
          ? 'O navegador bloqueou a janela do Google. Libere pop-ups para o Radar e tente de novo.'
          : 'Não foi possível entrar no Google.')),
    });
    cliente.requestAccessToken({ prompt: token ? '' : 'select_account' });
  });
}

/* ── Seletor (Google Picker) ───────────────────────────────────────────── */

export type Escolhido = { id: string; nome: string; mimeType: string };

/** Abre o seletor do Google e devolve o que a pessoa escolheu (vazio se cancelar). */
export async function escolherNoDrive(acesso: string): Promise<Escolhido[]> {
  await carregarScript('https://apis.google.com/js/api.js');
  await new Promise<void>((ok) => window.gapi!.load('picker', ok));
  const p = window.google!.picker;

  const meuDrive = new p.DocsView(p.ViewId.DOCS)
    .setIncludeFolders(true).setSelectFolderEnabled(true).setParent('root').setLabel('Meu Drive');
  const compartilhados = new p.DocsView(p.ViewId.DOCS)
    .setIncludeFolders(true).setSelectFolderEnabled(true).setOwnedByMe(false)
    .setLabel('Compartilhados comigo');
  const drives = new p.DocsView(p.ViewId.DOCS)
    .setIncludeFolders(true).setSelectFolderEnabled(true).setEnableDrives(true)
    .setLabel('Drives compartilhados');

  return new Promise((ok) => {
    let construtor = new p.PickerBuilder()
      .addView(meuDrive)
      .addView(compartilhados)
      .addView(drives)
      .enableFeature(p.Feature.MULTISELECT_ENABLED)
      .enableFeature(p.Feature.SUPPORT_DRIVES)
      .setLocale('pt-BR')
      .setTitle('Escolha arquivos ou pastas para trazer ao Radar')
      .setOAuthToken(acesso)
      .setDeveloperKey(API_KEY)
      .setCallback((dados: { action: string; docs?: { id: string; name: string; mimeType: string }[] }) => {
        if (dados.action === p.Action.PICKED) {
          ok((dados.docs ?? []).map((d) => ({ id: d.id, nome: d.name, mimeType: d.mimeType })));
        } else if (dados.action === p.Action.CANCEL) {
          ok([]);
        }
      });
    if (APP_ID) construtor = construtor.setAppId(APP_ID);
    construtor.build().setVisible(true);
  });
}

/* ── API do Drive ──────────────────────────────────────────────────────── */

type Meta = {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  shortcutDetails?: { targetId: string; targetMimeType: string };
};

const CAMPOS = 'id,name,mimeType,size,shortcutDetails';

async function api(acesso: string, caminho: string): Promise<Response> {
  const res = await fetch(`${API}${caminho}`, { headers: { authorization: `Bearer ${acesso}` } });
  if (res.status === 401) esquecerToken(); // venceu: o próximo pedido abre o login de novo
  return res;
}

async function meta(acesso: string, id: string): Promise<Meta | null> {
  const res = await api(acesso, `/files/${encodeURIComponent(id)}?fields=${CAMPOS}&supportsAllDrives=true`);
  return res.ok ? res.json() : null;
}

async function filhos(acesso: string, pastaId: string): Promise<Meta[]> {
  const todos: Meta[] = [];
  let pagina = '';
  do {
    const q = encodeURIComponent(`'${pastaId}' in parents and trashed = false`);
    const res = await api(
      acesso,
      `/files?q=${q}&fields=nextPageToken,files(${CAMPOS})&pageSize=1000`
        + `&supportsAllDrives=true&includeItemsFromAllDrives=true${pagina ? `&pageToken=${pagina}` : ''}`,
    );
    if (!res.ok) throw new Error('Não foi possível ler uma pasta do Google Drive.');
    const dados: { files: Meta[]; nextPageToken?: string } = await res.json();
    todos.push(...dados.files);
    pagina = dados.nextPageToken ?? '';
  } while (pagina);
  return todos;
}

/** Nome final no Radar: nativos do Google ganham a extensão do formato convertido. */
function nomeFinal(m: Meta): string {
  const exp = EXPORTAR[m.mimeType];
  if (!exp) return m.name;
  return m.name.toLowerCase().endsWith(`.${exp.ext}`) ? m.name : `${m.name}.${exp.ext}`;
}

async function baixar(acesso: string, m: Meta): Promise<File> {
  const exp = EXPORTAR[m.mimeType];
  const res = await api(
    acesso,
    exp
      ? `/files/${m.id}/export?mimeType=${encodeURIComponent(exp.mime)}`
      : `/files/${m.id}?alt=media&supportsAllDrives=true`,
  );
  if (!res.ok) {
    // A exportação de nativos do Google tem teto de 10 MB no próprio Google.
    const motivo = res.status === 403 && exp
      ? 'grande demais para o Google converter (limite de 10 MB); baixe pelo Drive em Arquivo › Fazer download'
      : `o Google respondeu ${res.status}`;
    throw new Error(`"${nomeFinal(m)}": ${motivo}`);
  }
  const blob = await res.blob();
  return new File([blob], nomeFinal(m), { type: exp?.mime ?? blob.type ?? m.mimeType });
}

/**
 * Transforma o que foi escolhido (arquivos e pastas) no formato do envio:
 * cada arquivo vira um item que só é baixado na hora de subir, com o caminho
 * de subpastas a recriar. Pastas são lidas por inteiro.
 */
export async function montarEnvio(
  acesso: string,
  escolhidos: { id: string }[],
  aoLer?: (itens: number) => void,
): Promise<{ envio: Envio; problemas: string[] }> {
  const envio: Envio = { itens: [], pastas: [] };
  const problemas: string[] = [];

  const incluir = async (m: Meta, caminho: string[]): Promise<void> => {
    if (m.mimeType === ATALHO && m.shortcutDetails) {
      const alvo = await meta(acesso, m.shortcutDetails.targetId);
      if (alvo) await incluir({ ...alvo, name: m.name }, caminho);
      else problemas.push(`atalho "${m.name}" aponta para algo sem acesso`);
      return;
    }
    if (m.mimeType === PASTA) {
      const dentro = [...caminho, m.name];
      envio.pastas.push(dentro);
      for (const f of await filhos(acesso, m.id)) await incluir(f, dentro);
      return;
    }
    if (m.mimeType.startsWith('application/vnd.google-apps.') && !EXPORTAR[m.mimeType]) {
      problemas.push(`"${m.name}" é um tipo do Google que não vira arquivo (formulário, site ou mapa)`);
      return;
    }
    const item: ItemEnvio = {
      nome: nomeFinal(m),
      pastas: caminho,
      tamanho: EXPORTAR[m.mimeType] ? null : Number(m.size ?? 0),
      obter: () => baixar(acesso, m),
    };
    envio.itens.push(item);
    aoLer?.(envio.itens.length);
  };

  for (const e of escolhidos) {
    const m = await meta(acesso, e.id);
    if (!m) { problemas.push('um item escolhido não pôde ser aberto (sem acesso?)'); continue; }
    await incluir(m, []);
  }
  return { envio, problemas };
}

/* ── Links e atalhos ───────────────────────────────────────────────────── */

/** Ids de arquivos e pastas em links do Drive/Docs ("…/d/ID/…", "…/folders/ID", "?id=ID"). */
export function idsEmLinks(texto: string): string[] {
  const ids = new Set<string>();
  for (const m of texto.matchAll(/(?:\/d\/|\/folders\/|[?&]id=)([\w-]{20,})/g)) ids.add(m[1]);
  return [...ids];
}

/** Tipo do Google que cada atalho do app de computador representa. */
const TIPO_DO_ATALHO: Record<string, string> = {
  gdoc: 'application/vnd.google-apps.document',
  gsheet: 'application/vnd.google-apps.spreadsheet',
  gslides: 'application/vnd.google-apps.presentation',
  gdraw: 'application/vnd.google-apps.drawing',
};

/**
 * Acha no Drive o documento de um atalho que não pôde ser lido — o "Google
 * Drive para computador" no Windows costuma bloquear a leitura dos .gdoc pelo
 * navegador. O nome do atalho é o título do documento e a extensão diz o
 * tipo. Com vários de mesmo nome, desempata pela pasta onde o atalho estava;
 * se ainda empatar, fica com o modificado mais recentemente e avisa.
 */
export async function acharPeloNome(
  acesso: string,
  nomeDoAtalho: string,
  pastaDoAtalho: string | undefined,
): Promise<{ id: string; aviso?: string } | null> {
  const ext = nomeDoAtalho.split('.').pop()?.toLowerCase() ?? '';
  const tipo = TIPO_DO_ATALHO[ext];
  if (!tipo) return null;
  const titulo = nomeDoAtalho.slice(0, -(ext.length + 1));
  const literal = titulo.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = encodeURIComponent(`name = '${literal}' and mimeType = '${tipo}' and trashed = false`);
  const res = await api(
    acesso,
    `/files?q=${q}&fields=files(id,parents,modifiedTime)&orderBy=modifiedTime desc&pageSize=20`
      + '&supportsAllDrives=true&includeItemsFromAllDrives=true&corpora=allDrives',
  );
  if (!res.ok) return null;
  const { files } = (await res.json()) as { files: { id: string; parents?: string[] }[] };
  if (files.length === 0) return null;
  if (files.length === 1) return { id: files[0].id };

  if (pastaDoAtalho) {
    const naPasta = [];
    for (const f of files) {
      const pai = f.parents?.[0] ? await meta(acesso, f.parents[0]) : null;
      if (pai && pai.name === pastaDoAtalho) naPasta.push(f);
    }
    if (naPasta.length === 1) return { id: naPasta[0].id };
  }
  return {
    id: files[0].id,
    aviso: `"${titulo}": havia ${files.length} documentos com esse nome no Drive; veio o alterado por último`,
  };
}

/**
 * O id do documento dentro de um atalho .gdoc/.gsheet do app de computador.
 * O atalho é um JSON pequeno com "doc_id" ou com a URL do documento.
 */
export async function idDoAtalho(arquivo: File): Promise<string | null> {
  try {
    const texto = await arquivo.text();
    try {
      const json = JSON.parse(texto) as { doc_id?: string; resource_id?: string; url?: string };
      if (json.doc_id) return json.doc_id;
      if (json.resource_id) return json.resource_id.split(':').pop() ?? null;
      if (json.url) return idsEmLinks(json.url)[0] ?? null;
    } catch {
      // não é JSON: tenta achar um link no texto
    }
    return idsEmLinks(texto)[0] ?? null;
  } catch {
    return null; // o app de computador às vezes nem deixa ler o atalho
  }
}

/* ── Edição no Google (cópias temporárias) ─────────────────────────────── */

/**
 * Cria no Drive da pessoa uma cópia convertida para o formato do Google
 * (Docs, Planilhas, Apresentações). Devolve o id e a data de modificação.
 */
export async function criarNoGoogle(
  acesso: string,
  arquivo: Blob,
  nome: string,
  googleMime: string,
): Promise<{ id: string; modificadoEm: string }> {
  const fronteira = `radar${Math.random().toString(36).slice(2)}`;
  const metadados = JSON.stringify({ name: nome.replace(/\.[^.]+$/, ''), mimeType: googleMime });
  const corpo = new Blob([
    `--${fronteira}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadados}\r\n`,
    `--${fronteira}\r\nContent-Type: ${arquivo.type || 'application/octet-stream'}\r\n\r\n`,
    arquivo,
    `\r\n--${fronteira}--`,
  ]);
  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime',
    {
      method: 'POST',
      headers: { authorization: `Bearer ${acesso}`, 'content-type': `multipart/related; boundary=${fronteira}` },
      body: corpo,
    },
  );
  if (res.status === 401) esquecerToken();
  if (!res.ok) throw new Error(`O Google não aceitou o arquivo (resposta ${res.status}).`);
  const dados: { id: string; modifiedTime: string } = await res.json();
  return { id: dados.id, modificadoEm: dados.modifiedTime };
}

/** Data de modificação da cópia no Google; null se ela foi apagada lá. */
export async function modificadoNoGoogle(acesso: string, id: string): Promise<string | null> {
  const res = await api(acesso, `/files/${encodeURIComponent(id)}?fields=modifiedTime,trashed`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`O Google respondeu ${res.status}.`);
  const dados: { modifiedTime: string; trashed?: boolean } = await res.json();
  return dados.trashed ? null : dados.modifiedTime;
}

/** A cópia convertida de volta para o formato original (.docx, .xlsx…). */
export async function exportarDoGoogle(acesso: string, id: string, mime: string): Promise<Blob> {
  const res = await api(acesso, `/files/${encodeURIComponent(id)}/export?mimeType=${encodeURIComponent(mime)}`);
  if (!res.ok) {
    throw new Error(res.status === 403
      ? 'o arquivo ficou grande demais para o Google converter (limite de 10 MB)'
      : `o Google respondeu ${res.status}`);
  }
  return res.blob();
}

/** Apaga a cópia temporária do Drive da pessoa (já apagada conta como sucesso). */
export async function apagarNoGoogle(acesso: string, id: string): Promise<void> {
  const res = await fetch(`${API}/files/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${acesso}` },
  });
  if (res.status === 401) esquecerToken();
  if (!res.ok && res.status !== 404) throw new Error(`O Google respondeu ${res.status} ao apagar a cópia.`);
}
