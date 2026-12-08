/**
 * Chamada de vídeo pelo Google Meet: cria uma sala nova com a conta Google de
 * quem clicou (API REST do Meet, escopo meetings.space.created — só criar
 * salas; o Radar não lê agenda, gravações nem nada do Meet). Roda no
 * navegador, com o mesmo cliente OAuth da importação do Drive. Ver
 * docs/google-meet.md.
 */
import { carregarScript, googleConfigurado } from '@/lib/google-drive';

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? '';
const ESCOPO = 'https://www.googleapis.com/auth/meetings.space.created';
const CHAVE_SESSAO = 'radar:google-meet-token';

export const meetConfigurado = googleConfigurado;

type Token = { valor: string; expira: number };

function lerGuardado(): Token | null {
  try {
    const t = JSON.parse(sessionStorage.getItem(CHAVE_SESSAO) ?? 'null') as Token | null;
    return t && typeof t.valor === 'string' && typeof t.expira === 'number' ? t : null;
  } catch {
    return null;
  }
}

let token: Token | null = typeof window === 'undefined' ? null : lerGuardado();

/** Já tem autorização válida (dá para abrir a aba do Meet no próprio clique). */
export function meetAutorizado(): boolean {
  return Boolean(token && token.expira > Date.now() + 60_000);
}

function esquecer() {
  token = null;
  try { sessionStorage.removeItem(CHAVE_SESSAO); } catch { /* nada a apagar */ }
}

async function autorizar(): Promise<string> {
  if (meetAutorizado()) return token!.valor;
  await carregarScript('https://accounts.google.com/gsi/client');
  const google = window.google!;
  return new Promise((ok, erro) => {
    const cliente = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: ESCOPO,
      callback: (r) => {
        if (!r.access_token) {
          erro(new Error(r.error === 'access_denied'
            ? 'A criação de chamadas no Google Meet não foi autorizada.'
            : 'Não foi possível entrar no Google.'));
          return;
        }
        token = { valor: r.access_token, expira: Date.now() + (r.expires_in ?? 3600) * 1000 };
        try { sessionStorage.setItem(CHAVE_SESSAO, JSON.stringify(token)); } catch { /* fica só na memória */ }
        ok(r.access_token);
      },
      error_callback: (e) => erro(new Error(e.type === 'popup_closed'
        ? 'A janela do Google foi fechada antes de terminar.'
        : e.type === 'popup_failed_to_open'
          ? 'O navegador bloqueou a janela do Google. Libere pop-ups para o Radar e tente de novo.'
          : 'Não foi possível entrar no Google.')),
    });
    cliente.requestAccessToken({ prompt: '' });
  });
}

/** Explica o erro do Meet em português (o mais comum: API não ativada no projeto). */
async function erroDoMeet(res: Response): Promise<Error> {
  const corpo = await res.json().catch(() => null) as { error?: { message?: string; status?: string } } | null;
  const msg = corpo?.error?.message ?? '';
  if (res.status === 403 && /has not been used|is disabled|SERVICE_DISABLED/i.test(msg + (corpo?.error?.status ?? ''))) {
    return new Error('A API do Google Meet ainda não foi ativada no Google Cloud do Radar. Veja docs/google-meet.md.');
  }
  if (res.status === 403) return new Error('Sua conta Google não pode criar reuniões no Meet por aqui. Fale com o administrador do Radar.');
  return new Error('Não foi possível criar a chamada no Google Meet. Tente de novo.');
}

/**
 * Endereço do Google para pedir a autorização indo e voltando na própria aba
 * (sem janela). Com prompt "none", quem já autorizou antes passa direto, sem
 * ver nada; na primeira vez, o Google mostra a tela de consentimento.
 */
export function urlDeAutorizacaoDoMeet(
  retorno: string,
  estado: string,
  opcoes: { silencioso: boolean; conta?: string | null },
): string {
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.searchParams.set('client_id', CLIENT_ID);
  u.searchParams.set('redirect_uri', retorno);
  u.searchParams.set('response_type', 'token');
  // O e-mail serve só para lembrar qual conta Google usar da próxima vez.
  u.searchParams.set('scope', `openid email ${ESCOPO}`);
  u.searchParams.set('include_granted_scopes', 'true');
  u.searchParams.set('state', estado);
  // Silencioso: quem já autorizou passa direto. Senão, sem "prompt": o Google
  // mostra só o mínimo (escolher a conta, se precisar; consentimento, só se faltar).
  if (opcoes.silencioso) u.searchParams.set('prompt', 'none');
  // Com mais de uma conta Google no navegador, dizer qual evita a tela de escolha.
  if (opcoes.conta) u.searchParams.set('login_hint', opcoes.conta);
  return u.toString();
}

const CHAVE_CONTA = 'radar:meet-conta';

/** A conta Google usada da última vez (para o Google não perguntar de novo). */
export function contaDoMeetLembrada(): string | null {
  try { return localStorage.getItem(CHAVE_CONTA); } catch { return null; }
}

/** Anota qual conta Google autorizou, a partir do próprio token. */
export async function lembrarContaDoMeet(acesso: string): Promise<void> {
  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { authorization: `Bearer ${acesso}` },
  }).catch(() => null);
  const dados = await res?.json().catch(() => null) as { email?: string } | null;
  if (dados?.email) {
    try { localStorage.setItem(CHAVE_CONTA, dados.email); } catch { /* sem armazenamento: pergunta de novo */ }
  }
}

/** Cria a sala com um token já obtido (o caminho da página /chamada/nova). */
export async function criarSalaComToken(acesso: string): Promise<string> {
  const criar = (corpo: string) => fetch('https://meet.googleapis.com/v2/spaces', {
    method: 'POST',
    headers: { authorization: `Bearer ${acesso}`, 'content-type': 'application/json' },
    body: corpo,
  }).catch(() => null);
  // Quem tem o link entra direto, sem esperar aprovação: o link só circula no chat da equipe.
  let res = await criar(JSON.stringify({ config: { accessType: 'OPEN' } }));
  if (res?.status === 400) res = await criar('{}'); // conta que não aceita essa configuração
  if (!res) throw new Error('Não foi possível falar com o Google. Confira a conexão e tente de novo.');
  if (!res.ok) throw await erroDoMeet(res);
  return ((await res.json()) as { meetingUri: string }).meetingUri;
}

/** Cria uma sala nova no Meet e devolve o endereço (https://meet.google.com/abc-mnop-xyz). */
export async function criarSalaDoMeet(): Promise<string> {
  if (!meetConfigurado) throw new Error('O login com o Google ainda não foi configurado no Radar.');
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const acesso = await autorizar();
    const res = await fetch('https://meet.googleapis.com/v2/spaces', {
      method: 'POST',
      headers: { authorization: `Bearer ${acesso}`, 'content-type': 'application/json' },
      // Quem tem o link entra direto, sem esperar aprovação: o link só circula no chat da equipe.
      body: JSON.stringify({ config: { accessType: 'OPEN' } }),
    }).catch(() => null);
    if (!res) throw new Error('Não foi possível falar com o Google. Confira a conexão e tente de novo.');
    if (res.status === 401) { esquecer(); continue; } // token vencido: pede de novo
    if (res.status === 400) {
      // Conta que não aceita a configuração de acesso: cria com a padrão.
      const padrao = await fetch('https://meet.googleapis.com/v2/spaces', {
        method: 'POST',
        headers: { authorization: `Bearer ${acesso}`, 'content-type': 'application/json' },
        body: '{}',
      }).catch(() => null);
      if (padrao?.ok) return ((await padrao.json()) as { meetingUri: string }).meetingUri;
      throw padrao ? await erroDoMeet(padrao) : new Error('Não foi possível falar com o Google.');
    }
    if (!res.ok) throw await erroDoMeet(res);
    return ((await res.json()) as { meetingUri: string }).meetingUri;
  }
  throw new Error('Não foi possível entrar no Google.');
}
