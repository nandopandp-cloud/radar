/**
 * Som de mensagem nova, gerado na hora pelo Web Audio (sem arquivo para
 * baixar). O navegador só libera áudio depois de um clique ou tecla na
 * página, então o contexto é criado ou retomado na primeira interação.
 */

let contexto: AudioContext | null = null;

function obterContexto(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!contexto) {
    const Ctor = window.AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try { contexto = new Ctor(); } catch { return null; }
  }
  return contexto;
}

/** Prepara o áudio na primeira interação com a página. Devolve a limpeza. */
export function liberarSomNaInteracao(): () => void {
  const liberar = () => {
    const c = obterContexto();
    if (c && c.state === 'suspended') void c.resume().catch(() => {});
  };
  const opcoes = { capture: true, passive: true } as const;
  window.addEventListener('pointerdown', liberar, opcoes);
  window.addEventListener('keydown', liberar, opcoes);
  return () => {
    window.removeEventListener('pointerdown', liberar, opcoes);
    window.removeEventListener('keydown', liberar, opcoes);
  };
}

/** Duas notas curtas e suaves, subindo (como um "plim"). */
export function tocarSomDeMensagem(): void {
  const c = obterContexto();
  if (!c) return;
  if (c.state === 'suspended') void c.resume().catch(() => {});
  const agora = c.currentTime + 0.02;
  const notas: [number, number][] = [[880, 0], [1318.5, 0.11]];
  for (const [frequencia, atraso] of notas) {
    const osc = c.createOscillator();
    const ganho = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = frequencia;
    const inicio = agora + atraso;
    ganho.gain.setValueAtTime(0.0001, inicio);
    ganho.gain.exponentialRampToValueAtTime(0.22, inicio + 0.015);
    ganho.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.32);
    osc.connect(ganho).connect(c.destination);
    osc.start(inicio);
    osc.stop(inicio + 0.34);
  }
}

const CHAVE_ULTIMO = 'radar:chat-som-ultimo';

/**
 * Com o Radar aberto em várias abas, cada uma recebe o mesmo evento: só a
 * primeira a anotar a mensagem toca o som.
 */
export function primeiraAbaATocar(mensagemId: string): boolean {
  try {
    if (localStorage.getItem(CHAVE_ULTIMO) === mensagemId) return false;
    localStorage.setItem(CHAVE_ULTIMO, mensagemId);
  } catch { /* sem armazenamento: toca mesmo assim */ }
  return true;
}
