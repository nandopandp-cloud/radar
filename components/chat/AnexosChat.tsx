'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArquivoIcone } from '@/components/ArquivoIcone';
import { IconeBaixar, IconePausar, IconeTocar } from '@/components/icones';
import { formatarTamanho } from '@/lib/anexos';
import { DURACAO_MAXIMA_AUDIO, duracaoTexto, ehAudioGravado, ehImagem, type MensagemUI } from '@/lib/chat';
import { tipoVisual } from '@/lib/documentos';

/* ── Envio ao R2 ───────────────────────────────────────────────────────── */

export type ArquivoParaEnviar = { arquivo: Blob; nome: string; tipo: string; duracao: number | null };

/** Pede ao Radar os links de envio (um por arquivo) para a conversa. */
export async function pedirLinks(
  conversaId: string, arquivos: ArquivoParaEnviar[],
): Promise<{ chave: string; url: string }[]> {
  const res = await fetch(`/api/chat/conversas/${conversaId}/envio`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ arquivos: arquivos.map((a) => ({ nome: a.nome, tamanho: a.arquivo.size })) }),
  }).catch(() => null);
  const dados = await res?.json().catch(() => null);
  if (!res?.ok || !Array.isArray(dados)) throw new Error(dados?.erro ?? 'Não foi possível preparar o envio.');
  return dados;
}

/** Sobe o arquivo direto no R2, avisando o progresso (o fetch não informa). */
export function subirAoR2(url: string, arquivo: Blob, aoProgresso: (p: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) aoProgresso(e.loaded / e.total); };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error('envio recusado')));
    xhr.onerror = () => reject(new Error('sem conexão'));
    xhr.send(arquivo);
  });
}

/* ── Gravação de voz ───────────────────────────────────────────────────── */

/** O formato que o navegador grava: Chrome e Firefox em WebM/Opus, Safari em MP4/AAC. */
function formatoDeGravacao(): { mime: string; extensao: string } | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const opcoes = [
    { mime: 'audio/webm;codecs=opus', extensao: 'webm' },
    { mime: 'audio/mp4', extensao: 'm4a' },
    { mime: 'audio/ogg;codecs=opus', extensao: 'ogg' },
    { mime: 'audio/webm', extensao: 'webm' },
  ];
  return opcoes.find((o) => MediaRecorder.isTypeSupported(o.mime)) ?? { mime: '', extensao: 'webm' };
}

export type EstadoGravador = 'parado' | 'pedindo' | 'gravando';

/**
 * Grava pelo microfone. `parar(true)` entrega o áudio pronto; `parar(false)`
 * descarta. A gravação para sozinha ao chegar em DURACAO_MAXIMA_AUDIO.
 */
export function useGravador(aoTerminar: (a: ArquivoParaEnviar) => void, aoErro: (msg: string) => void) {
  const [estado, setEstado] = useState<EstadoGravador>('parado');
  const [segundos, setSegundos] = useState(0);
  const gravador = useRef<MediaRecorder | null>(null);
  const enviar = useRef(false);
  const inicio = useRef(0);
  const terminar = useRef(aoTerminar);
  terminar.current = aoTerminar;

  const parar = useCallback((mandar: boolean) => {
    enviar.current = mandar;
    const g = gravador.current;
    if (g && g.state !== 'inactive') g.stop();
  }, []);

  const iniciar = useCallback(async () => {
    const formato = formatoDeGravacao();
    if (!formato || !navigator.mediaDevices?.getUserMedia) {
      aoErro('Este navegador não grava áudio. Tente pelo Chrome, Edge ou Safari atualizados.');
      return;
    }
    setEstado('pedindo');
    let fluxo: MediaStream;
    try {
      fluxo = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      setEstado('parado');
      const nome = (e as DOMException)?.name;
      aoErro(nome === 'NotAllowedError' || nome === 'SecurityError'
        ? 'O navegador bloqueou o microfone. Libere o acesso no cadeado ao lado do endereço e tente de novo.'
        : nome === 'NotFoundError'
          ? 'Nenhum microfone encontrado neste aparelho.'
          : 'Não foi possível usar o microfone.');
      return;
    }

    const g = new MediaRecorder(fluxo, formato.mime ? { mimeType: formato.mime, audioBitsPerSecond: 32_000 } : undefined);
    const pedacos: Blob[] = [];
    g.ondataavailable = (e) => { if (e.data.size > 0) pedacos.push(e.data); };
    g.onstop = () => {
      fluxo.getTracks().forEach((t) => t.stop());
      gravador.current = null;
      setEstado('parado');
      const duracao = Math.round((Date.now() - inicio.current) / 1000);
      if (!enviar.current) return;
      if (duracao < 1 || pedacos.length === 0) { aoErro('Áudio curto demais.'); return; }
      // O tipo sem parâmetros ("audio/webm"), que é o que o servidor aceita.
      const tipo = (g.mimeType || formato.mime || 'audio/webm').split(';')[0];
      const extensao = tipo === 'audio/mp4' ? 'm4a' : tipo === 'audio/ogg' ? 'ogg' : formato.extensao;
      const agora = new Date();
      const carimbo = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`
        + `-${String(agora.getHours()).padStart(2, '0')}${String(agora.getMinutes()).padStart(2, '0')}`;
      terminar.current({
        arquivo: new Blob(pedacos, { type: tipo }),
        nome: `audio-${carimbo}.${extensao}`,
        tipo,
        duracao: Math.min(duracao, DURACAO_MAXIMA_AUDIO),
      });
    };
    gravador.current = g;
    enviar.current = false;
    inicio.current = Date.now();
    setSegundos(0);
    g.start(1000);
    setEstado('gravando');
  }, [aoErro]);

  /* Relógio da gravação e o teto de duração. */
  useEffect(() => {
    if (estado !== 'gravando') return;
    const t = setInterval(() => {
      const s = Math.floor((Date.now() - inicio.current) / 1000);
      setSegundos(s);
      if (s >= DURACAO_MAXIMA_AUDIO) parar(true);
    }, 250);
    return () => clearInterval(t);
  }, [estado, parar]);

  /* Saiu da conversa no meio da gravação: descarta e libera o microfone. */
  useEffect(() => () => parar(false), [parar]);

  return { estado, segundos, iniciar, parar };
}

/* ── O arquivo dentro do balão ─────────────────────────────────────────── */

export function urlDoArquivo(m: MensagemUI, baixar = false): string {
  if (m.local) return m.local;
  return `/api/chat/arquivos/${m.id}${baixar ? '?baixar=1' : ''}`;
}

export function ArquivoNaMensagem({
  m, aoCarregarImagem, aoAbrirImagem,
}: {
  m: MensagemUI;
  aoCarregarImagem: (el: HTMLElement) => void;
  /** Abre a imagem no visualizador do Radar (Ctrl/Cmd+clique ainda abre numa aba). */
  aoAbrirImagem?: () => void;
}) {
  const a = m.arquivo!;
  const enviando = m.pendente && m.progresso !== undefined && m.progresso < 1;

  if (ehAudioGravado(a)) {
    return (
      <div className="chat-arq-audio" onClick={(e) => e.stopPropagation()}>
        {m.pendente
          ? <span className="chat-audio-enviando">Enviando áudio de {duracaoTexto(a.duracao!)}… {Math.round((m.progresso ?? 0) * 100)}%</span>
          : <PlayerAudio src={urlDoArquivo(m)} duracao={a.duracao!} />}
      </div>
    );
  }

  if (ehImagem(a) && (m.local || !m.pendente)) {
    return (
      <a
        className="chat-arq-imagem"
        href={m.pendente ? undefined : urlDoArquivo(m)}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => {
          e.stopPropagation();
          if (m.pendente || !aoAbrirImagem || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          aoAbrirImagem();
        }}
        title={a.nome}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={urlDoArquivo(m)} alt={a.nome} loading="lazy" onLoad={(e) => aoCarregarImagem(e.currentTarget)} />
        {enviando && <span className="chat-arq-progresso" style={{ width: `${Math.round((m.progresso ?? 0) * 100)}%` }} />}
      </a>
    );
  }

  return (
    <div className="chat-arq-cartao" onClick={(e) => e.stopPropagation()}>
      <ArquivoIcone tipo={tipoVisual(a.nome, a.tipo)} size={17} />
      <div className="chat-arq-info">
        {m.pendente
          ? <span className="chat-arq-nome">{a.nome}</span>
          : <a className="chat-arq-nome" href={urlDoArquivo(m)} target="_blank" rel="noopener noreferrer" title={`Abrir ${a.nome}`}>{a.nome}</a>}
        <span className="chat-arq-tam">
          {enviando ? `Enviando… ${Math.round((m.progresso ?? 0) * 100)}%` : formatarTamanho(a.tamanho)}
        </span>
        {enviando && <span className="chat-arq-barra"><span style={{ width: `${Math.round((m.progresso ?? 0) * 100)}%` }} /></span>}
      </div>
      {!m.pendente && (
        <a className="btn-icone chat-arq-baixar" href={urlDoArquivo(m, true)} aria-label={`Baixar ${a.nome}`} title="Baixar">
          <IconeBaixar size={16} />
        </a>
      )}
    </div>
  );
}

/** Só um áudio toca por vez: dar play num pausa o anterior. */
let tocando: HTMLAudioElement | null = null;
const VELOCIDADES = [1, 1.5, 2];

function PlayerAudio({ src, duracao }: { src: string; duracao: number }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [tocandoAgora, setTocandoAgora] = useState(false);
  const [posicao, setPosicao] = useState(0);
  const [velocidade, setVelocidade] = useState(1);
  const [erro, setErro] = useState(false);
  // O WebM gravado pelo Chrome não traz a duração no arquivo: vale a que foi medida ao gravar.
  const total = Math.max(duracao, 1);

  function alternar() {
    const el = audio.current;
    if (!el) return;
    if (el.paused) {
      if (tocando && tocando !== el) tocando.pause();
      tocando = el;
      el.playbackRate = velocidade;
      void el.play().catch(() => setErro(true));
    } else {
      el.pause();
    }
  }

  function trocarVelocidade() {
    const nova = VELOCIDADES[(VELOCIDADES.indexOf(velocidade) + 1) % VELOCIDADES.length];
    setVelocidade(nova);
    if (audio.current) audio.current.playbackRate = nova;
  }

  return (
    <div className="chat-player">
      <audio
        ref={audio}
        src={src}
        preload="none"
        onPlay={() => setTocandoAgora(true)}
        onPause={() => setTocandoAgora(false)}
        onEnded={() => { setTocandoAgora(false); setPosicao(0); }}
        onTimeUpdate={(e) => setPosicao(e.currentTarget.currentTime)}
        onError={() => setErro(true)}
      />
      <button className="chat-player-botao" onClick={alternar} aria-label={tocandoAgora ? 'Pausar áudio' : 'Ouvir áudio'}>
        {tocandoAgora ? <IconePausar size={16} /> : <IconeTocar size={16} />}
      </button>
      <input
        className="chat-player-barra"
        type="range"
        min={0}
        max={total}
        step={0.1}
        value={Math.min(posicao, total)}
        aria-label="Posição do áudio"
        style={{ ['--feito' as string]: `${(Math.min(posicao, total) / total) * 100}%` }}
        onChange={(e) => {
          const v = Number(e.target.value);
          setPosicao(v);
          if (audio.current) audio.current.currentTime = v;
        }}
      />
      <span className="chat-player-tempo">
        {erro ? 'não abriu' : duracaoTexto(tocandoAgora || posicao > 0 ? posicao : duracao)}
      </span>
      <button className="chat-player-vel" onClick={trocarVelocidade} aria-label="Velocidade do áudio">
        {String(velocidade).replace('.', ',')}x
      </button>
    </div>
  );
}
