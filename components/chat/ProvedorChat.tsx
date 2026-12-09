'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { mencionados, semFormatacao } from '@/lib/formato';
import { EVENTO_DEMANDA_NOVA, EVENTO_NAVEGADOR_DEMANDA_NOVA, type AvisoDemandaNova } from '@/lib/novidades';
import {
  CANAL_PRESENCA, canalDoUsuario, EVENTO_CONVERSA, EVENTO_LIDA, EVENTO_MENSAGEM, EVENTO_STATUS, ehStatusChat,
  previaDaMensagem, tituloDaConversa, type ConversaUI, type MensagemUI, type PessoaChat, type StatusChat,
} from '@/lib/chat';
import type { Notificar } from '@/lib/tipos';
import { liberarSomNaInteracao, primeiraAbaATocar, tocarSomDeMensagem } from '@/components/chat/somChat';
import { useAvisoNaAba } from '@/components/chat/avisoNaAba';

const CHAVE_PUSHER = process.env.NEXT_PUBLIC_PUSHER_KEY ?? '';
const CLUSTER_PUSHER = process.env.NEXT_PUBLIC_PUSHER_CLUSTER ?? '';
const tempoReal = Boolean(CHAVE_PUSHER && CLUSTER_PUSHER);

/** Sem o Pusher, o chat confere a lista de tempos em tempos (só com a aba visível). */
const INTERVALO_SEM_TEMPO_REAL_MS = 15_000;

/**
 * O que a conversa aberta precisa saber: chegou/mudou uma mensagem (com ela,
 * quando o evento a trouxe) ou algo mudou e é preciso buscar de novo.
 */
export type AvisoChat =
  | { tipo: 'mensagem'; conversaId: string; mensagem?: MensagemUI }
  | { tipo: 'sincronizar' };

type Contexto = {
  ativo: boolean;
  meuId: string;
  /** Só administradores apagam conversas (André e Fernanda, hoje). */
  podeApagarConversas: boolean;
  tempoReal: boolean;
  conversas: ConversaUI[] | null;
  naoLidas: number;
  pessoas: PessoaChat[];
  avatarDe: (id: string) => string | null;
  aberta: string | null;
  setAberta: (id: string | null) => void;
  /**
   * Abre uma conversa do jeito certo para a tela: no computador com a bandeja
   * reduzida, numa janela própria; ampliada ou no celular, dentro da bandeja.
   */
  abrirConversa: (id: string) => void;
  /** Conversas abertas em janelas separadas (a primeira fica mais perto da bandeja). */
  janelas: JanelaChat[];
  fecharJanela: (id: string) => void;
  minimizarJanela: (id: string, minimizada: boolean) => void;
  /** Uma janela de cada vez pode ocupar quase a tela toda. */
  maximizarJanela: (id: string, maximizada: boolean) => void;
  /** Solta a janela numa posição (arrastada) ou, com null, encaixa de volta na fila de baixo. */
  moverJanela: (id: string, posicao: { x: number; y: number } | null) => void;
  /** Traz a janela para a frente das outras soltas. */
  trazerJanela: (id: string) => void;
  /** Quantas janelas cabem na tela agora (as demais ficam guardadas, sem aparecer). */
  setLimiteJanelas: (n: number) => void;
  limiteJanelas: number;
  /** Tela de computador (acima de 900 px): só nela existem as janelas. */
  computador: boolean;
  /** Bandeja ampliada (lista e conversa lado a lado). */
  ampla: boolean;
  setAmpla: (v: boolean) => void;
  /** Chamada de vídeo chegando agora (mostra o aviso com Atender/Recusar). */
  chamadaRecebida: ChamadaRecebida | null;
  fecharChamada: () => void;
  /** A bandeja flutuante das conversas está aberta. */
  bandeja: boolean;
  setBandeja: (v: boolean | ((atual: boolean) => boolean)) => void;
  /** Toca um som quando chega mensagem nova (preferência deste navegador). */
  som: boolean;
  setSom: (v: boolean) => void;
  recarregar: () => Promise<ConversaUI[] | null>;
  /** Põe (ou atualiza) uma conversa na lista sem esperar a próxima carga. */
  guardarConversa: (c: ConversaUI) => void;
  tirarConversa: (id: string) => void;
  /** Mensagem enviada daqui: atualiza a prévia na lista na hora. */
  registrarEnviada: (m: MensagemUI) => void;
  /** forcar: avisa o servidor mesmo que a lista ainda não conte nada como não lido. */
  marcarLida: (conversaId: string, forcar?: boolean) => void;
  ouvir: (fn: (a: AvisoChat) => void) => () => void;
  /**
   * O status que os outros veem de uma pessoa: offline se ela não está com o
   * Radar aberto (ou escolheu aparecer offline); senão, o que ela escolheu.
   */
  statusDe: (id: string) => StatusChat;
  /** O que eu escolhi (pode ser "aparecer offline"). */
  meuStatus: StatusChat;
  setMeuStatus: (s: StatusChat) => void;
};

const Ctx = createContext<Contexto | null>(null);

export function useChat(): Contexto | null {
  return useContext(Ctx);
}

const CHAVE_BANDEJA = 'radar:chat-bandeja';
/** Até quanto tempo depois de criada uma chamada ainda "toca" para quem recebe. */
const JANELA_CHAMADA_MS = 60_000;

export type ChamadaRecebida = { mensagem: MensagemUI; conversa: ConversaUI };
const CHAVE_JANELAS = 'radar:chat-janelas';
const CHAVE_AMPLA = 'radar:chat-ampla';
/** Guardadas no máximo (as que não cabem na tela ficam escondidas até sobrar espaço). */
const MAXIMO_JANELAS = 6;

export type JanelaChat = {
  id: string;
  minimizada: boolean;
  maximizada?: boolean;
  /** Arrastada pela pessoa: fica nesta posição (canto de cima à esquerda), fora da fila de baixo. */
  solta?: { x: number; y: number } | null;
  /** Quando veio para a frente por último (ordem entre as soltas). */
  frente?: number;
};
const CHAVE_SOM = 'radar:chat-som';

export function ProvedorChat({
  ativo,
  meuId,
  podeApagarConversas = false,
  notificar,
  children,
}: {
  ativo: boolean;
  meuId: string;
  podeApagarConversas?: boolean;
  notificar: Notificar;
  children: React.ReactNode;
}) {
  const [conversas, setConversas] = useState<ConversaUI[] | null>(null);
  /* A bandeja aberta sobrevive ao recarregar (só neste navegador). */
  const [bandeja, setBandejaEstado] = useState(false);
  useEffect(() => {
    try { if (localStorage.getItem(CHAVE_BANDEJA) === '1') setBandejaEstado(true); } catch { /* sem armazenamento */ }
  }, []);
  const setBandeja = useCallback((v: boolean | ((atual: boolean) => boolean)) => {
    setBandejaEstado((atual) => {
      const nova = typeof v === 'function' ? v(atual) : v;
      try { localStorage.setItem(CHAVE_BANDEJA, nova ? '1' : '0'); } catch { /* sem armazenamento */ }
      return nova;
    });
  }, []);
  const [som, setSomEstado] = useState(true);
  useEffect(() => {
    try { if (localStorage.getItem(CHAVE_SOM) === '0') setSomEstado(false); } catch { /* sem armazenamento */ }
  }, []);
  const setSom = useCallback((v: boolean) => {
    setSomEstado(v);
    try { localStorage.setItem(CHAVE_SOM, v ? '1' : '0'); } catch { /* sem armazenamento */ }
    if (v) tocarSomDeMensagem();
  }, []);
  /** Faz a aba piscar (definido mais abaixo, quando o total de não lidas existe). */
  const chamarNaAba = useRef<(texto: string) => void>(() => {});
  const somLigado = useRef(som);
  somLigado.current = som;
  useEffect(() => (ativo ? liberarSomNaInteracao() : undefined), [ativo]);

  /** A bandeja está à vista (decide se a mensagem nova vira aviso). */
  const telaAberta = bandeja;
  const [pessoas, setPessoas] = useState<PessoaChat[]>([]);
  const [chamadaRecebida, setChamadaRecebida] = useState<ChamadaRecebida | null>(null);
  const fecharChamada = useCallback(() => setChamadaRecebida(null), []);
  const [aberta, setAberta] = useState<string | null>(null);

  /* Bandeja ampliada: preferência deste navegador. */
  const [ampla, setAmplaEstado] = useState(false);
  useEffect(() => {
    try { setAmplaEstado(localStorage.getItem(CHAVE_AMPLA) === '1'); } catch { /* sem armazenamento */ }
  }, []);
  const setAmpla = useCallback((v: boolean) => {
    setAmplaEstado(v);
    try { localStorage.setItem(CHAVE_AMPLA, v ? '1' : '0'); } catch { /* sem armazenamento */ }
  }, []);

  /* Computador ou celular: as janelas separadas só existem no computador. */
  const [computador, setComputador] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 901px)');
    const atualizar = () => setComputador(mq.matches);
    atualizar();
    mq.addEventListener('change', atualizar);
    return () => mq.removeEventListener('change', atualizar);
  }, []);
  const modoJanelas = computador && !ampla;

  /* Janelas de conversa: sobrevivem ao recarregar (só neste navegador). */
  const [janelas, setJanelasEstado] = useState<JanelaChat[]>([]);
  const [limiteJanelas, setLimiteJanelas] = useState(MAXIMO_JANELAS);
  useEffect(() => {
    try {
      const salvas = JSON.parse(localStorage.getItem(CHAVE_JANELAS) ?? '[]');
      if (Array.isArray(salvas)) {
        setJanelasEstado(salvas
          .filter((j): j is JanelaChat => typeof j?.id === 'string')
          .map((j) => ({
            id: j.id,
            minimizada: Boolean(j.minimizada),
            maximizada: Boolean(j.maximizada) && !j.minimizada,
            solta: j.solta && Number.isFinite(j.solta.x) && Number.isFinite(j.solta.y) ? { x: j.solta.x, y: j.solta.y } : null,
            frente: Number(j.frente) || 0,
          }))
          .slice(0, MAXIMO_JANELAS));
      }
    } catch { /* sem armazenamento */ }
  }, []);
  const setJanelas = useCallback((fn: (atual: JanelaChat[]) => JanelaChat[]) => {
    setJanelasEstado((atual) => {
      const nova = fn(atual).slice(0, MAXIMO_JANELAS);
      try { localStorage.setItem(CHAVE_JANELAS, JSON.stringify(nova)); } catch { /* sem armazenamento */ }
      return nova;
    });
  }, []);
  const abrirJanela = useCallback((id: string) => {
    // Vem para a frente (perto da bandeja) e aberta; a mais antiga sai se passar do máximo.
    // Se já estava solta, continua onde a pessoa a deixou (só vem para a frente).
    setJanelas((atual) => {
      const antes = atual.find((j) => j.id === id);
      return [{ ...antes, id, minimizada: false, frente: Date.now() }, ...atual.filter((j) => j.id !== id)];
    });
  }, [setJanelas]);
  const fecharJanela = useCallback((id: string) => {
    setJanelas((atual) => atual.filter((j) => j.id !== id));
  }, [setJanelas]);
  const minimizarJanela = useCallback((id: string, minimizada: boolean) => {
    // Minimizar uma janela maximizada também a devolve ao tamanho normal.
    setJanelas((atual) => atual.map((j) => (j.id === id ? { ...j, minimizada, maximizada: minimizada ? false : j.maximizada } : j)));
  }, [setJanelas]);
  const maximizarJanela = useCallback((id: string, maximizada: boolean) => {
    setJanelas((atual) => atual.map((j) => (j.id === id
      ? { ...j, maximizada, minimizada: maximizada ? false : j.minimizada }
      : { ...j, maximizada: false })));
  }, [setJanelas]);
  const moverJanela = useCallback((id: string, posicao: { x: number; y: number } | null) => {
    setJanelas((atual) => atual.map((j) => (j.id === id
      ? { ...j, solta: posicao ? { x: Math.round(posicao.x), y: Math.round(posicao.y) } : null, maximizada: false, frente: Date.now() }
      : j)));
  }, [setJanelas]);
  const trazerJanela = useCallback((id: string) => {
    setJanelas((atual) => {
      const j = atual.find((x) => x.id === id);
      if (!j?.solta) return atual; // as encaixadas não se sobrepõem: nada a fazer
      const maior = Math.max(0, ...atual.map((x) => x.frente ?? 0));
      if ((j.frente ?? 0) === maior) return atual;
      return atual.map((x) => (x.id === id ? { ...x, frente: Date.now() } : x));
    });
  }, [setJanelas]);
  const abrirConversa = useCallback((id: string) => {
    if (modoJanelas) abrirJanela(id);
    else setAberta(id);
  }, [modoJanelas, abrirJanela]);
  /* Reduziu a bandeja com uma conversa aberta nela: a conversa vira janela. */
  useEffect(() => {
    if (!modoJanelas || !aberta) return;
    abrirJanela(aberta);
    setAberta(null);
  }, [modoJanelas, aberta, abrirJanela]);
  /* Conversa que sumiu da lista (saiu do grupo, foi excluída): a janela fecha. */
  useEffect(() => {
    if (!conversas) return;
    const existem = new Set(conversas.map((c) => c.id));
    if (janelas.some((j) => !existem.has(j.id))) setJanelas((atual) => atual.filter((j) => existem.has(j.id)));
  }, [conversas, janelas, setJanelas]);

  const ouvintes = useRef(new Set<(a: AvisoChat) => void>());
  const avisar = useRef(notificar);
  avisar.current = notificar;
  const estado = useRef({ telaAberta, aberta, conversas, modoJanelas, computador, janelas, limiteJanelas });
  estado.current = { telaAberta, aberta, conversas, modoJanelas, computador, janelas, limiteJanelas };

  const emitir = useCallback((a: AvisoChat) => {
    ouvintes.current.forEach((fn) => fn(a));
  }, []);

  const ouvir = useCallback((fn: (a: AvisoChat) => void) => {
    ouvintes.current.add(fn);
    return () => { ouvintes.current.delete(fn); };
  }, []);

  /** A conversa está aberta e à vista: o que chega nela já conta como lido. */
  const estaVendo = useCallback((conversaId: string) => {
    const e = estado.current;
    if (document.visibilityState !== 'visible') return false;
    if (e.telaAberta && !e.modoJanelas && e.aberta === conversaId) return true;
    // Janela à vista: aberta (não minimizada) e entre as que cabem na tela.
    // Soltas aparecem sempre; as encaixadas, só as que cabem na fila.
    const encaixadas = e.janelas.filter((j) => !j.solta).slice(0, e.limiteJanelas);
    return e.computador && [...encaixadas, ...e.janelas.filter((j) => j.solta)]
      .some((j) => j.id === conversaId && !j.minimizada);
  }, []);

  const avisarNova = useCallback((c: ConversaUI, m: MensagemUI) => {
    // Chamada de vídeo recém-criada por outra pessoa: aviso de chamada (com toque),
    // mesmo com a conversa aberta.
    if (m.chamada && m.autorId !== meuId && Date.now() - Date.parse(m.criadaEm) < JANELA_CHAMADA_MS) {
      setChamadaRecebida({ mensagem: m, conversa: c });
      chamarNaAba.current(`📹 ${m.autorNome?.split(' ')[0] ?? 'Alguém'} está te chamando`);
      return;
    }
    if (m.autorId === meuId || m.tipo === 'SISTEMA' || estaVendo(c.id)) return;
    const titulo = tituloDaConversa(c, meuId);
    const previa = previaDaMensagem(m, meuId, c.tipo === 'GRUPO');
    const curta = previa.length > 90 ? `${previa.slice(0, 90)}…` : previa;
    const quem = m.autorNome?.split(' ')[0];
    if (mencionados(m.texto).includes(meuId)) {
      // Marcaram com @: o aviso diz isso, com destaque, e fica mais tempo na tela.
      const onde = c.tipo === 'GRUPO' ? ` em ${titulo}` : '';
      avisar.current(`@ ${quem ?? 'Alguém'} mencionou você${onde}: ${semFormatacao(m.texto).slice(0, 90)}`, 'ok');
      if (somLigado.current && primeiraAbaATocar(m.id)) tocarSomDeMensagem();
      chamarNaAba.current(`🔔 ${quem ?? 'Alguém'} mencionou você`);
      return;
    }
    avisar.current(c.tipo === 'GRUPO' ? `${titulo} · ${curta}` : `${titulo}: ${curta}`, 'info');
    if (somLigado.current && primeiraAbaATocar(m.id)) tocarSomDeMensagem();
    chamarNaAba.current(c.tipo === 'GRUPO'
      ? `💬 ${quem ? `${quem} em ` : ''}${titulo}`
      : `💬 ${titulo.split(' ')[0]} mandou mensagem`);
  }, [meuId, estaVendo]);

  const recarregar = useCallback(async () => {
    if (!ativo) return null;
    const res = await fetch('/api/chat/conversas').catch(() => null);
    if (!res?.ok) return null;
    const lista: ConversaUI[] = await res.json();
    const antes = estado.current.conversas;
    // Sem tempo real, é aqui que se descobre mensagem nova: compara com a lista anterior.
    if (antes) {
      for (const c of lista) {
        const velha = antes.find((x) => x.id === c.id);
        if (velha && velha.ultimaEm !== c.ultimaEm) {
          emitir({ tipo: 'mensagem', conversaId: c.id });
          if (c.ultima && c.naoLidas > velha.naoLidas) avisarNova(c, c.ultima);
        } else if (!velha && c.ultima && c.naoLidas > 0) {
          // Conversa que acabou de aparecer: a primeira mensagem de alguém também avisa.
          avisarNova(c, c.ultima);
        }
      }
    }
    setConversas(lista);
    return lista;
  }, [ativo, emitir, avisarNova]);

  const guardarConversa = useCallback((c: ConversaUI) => {
    setConversas((lista) => {
      const resto = (lista ?? []).filter((x) => x.id !== c.id);
      return [c, ...resto].sort((a, b) => b.ultimaEm.localeCompare(a.ultimaEm));
    });
  }, []);

  const tirarConversa = useCallback((id: string) => {
    setConversas((lista) => lista?.filter((x) => x.id !== id) ?? lista);
    setAberta((a) => (a === id ? null : a));
    setJanelas((atual) => atual.filter((j) => j.id !== id));
  }, [setJanelas]);

  const aplicarMensagem = useCallback((m: MensagemUI, contarComoNova: boolean) => {
    setConversas((lista) => {
      if (!lista) return lista;
      const c = lista.find((x) => x.id === m.conversaId);
      if (!c) return lista;
      const ehUltima = !c.ultima || c.ultima.id === m.id || m.criadaEm >= c.ultima.criadaEm;
      const atualizada: ConversaUI = {
        ...c,
        ultima: ehUltima ? m : c.ultima,
        ultimaEm: ehUltima && m.criadaEm > c.ultimaEm ? m.criadaEm : c.ultimaEm,
        naoLidas: contarComoNova ? c.naoLidas + 1 : c.naoLidas,
        mencoes: contarComoNova && mencionados(m.texto).includes(meuId) ? (c.mencoes ?? 0) + 1 : c.mencoes,
      };
      return [atualizada, ...lista.filter((x) => x.id !== c.id)]
        .sort((a, b) => b.ultimaEm.localeCompare(a.ultimaEm));
    });
  }, [meuId]);

  const registrarEnviada = useCallback((m: MensagemUI) => aplicarMensagem(m, false), [aplicarMensagem]);

  const marcarLida = useCallback((conversaId: string, forcar = false) => {
    const c = estado.current.conversas?.find((x) => x.id === conversaId);
    if (!c || (c.naoLidas === 0 && !forcar)) return;
    setConversas((lista) => lista?.map((x) => (x.id === conversaId ? { ...x, naoLidas: 0, mencoes: 0 } : x)) ?? lista);
    void fetch(`/api/chat/conversas/${conversaId}/lida`, { method: 'POST' }).catch(() => {});
  }, []);

  /* Status: o que cada pessoa escolheu (do servidor) e quem está conectado (do Pusher). */
  const [statusEscolhido, setStatusEscolhido] = useState<Record<string, StatusChat>>({});
  /** Quem está com o Radar aberto agora; nulo sem tempo real (aí não dá para saber). */
  const [conectados, setConectados] = useState<Set<string> | null>(null);
  const carregarStatus = useCallback(async () => {
    const r = await fetch('/api/chat/status').catch(() => null);
    const dados = await r?.json().catch(() => null);
    if (r?.ok && dados?.status) setStatusEscolhido(dados.status);
  }, []);
  const meuStatus = statusEscolhido[meuId] ?? 'DISPONIVEL';
  const meuStatusAtual = useRef(meuStatus);
  meuStatusAtual.current = meuStatus;
  const statusDe = useCallback((id: string): StatusChat => {
    const escolhido = statusEscolhido[id] ?? 'DISPONIVEL';
    if (id === meuId) return escolhido;
    if (conectados && !conectados.has(id)) return 'OFFLINE';
    return escolhido;
  }, [statusEscolhido, conectados, meuId]);
  const setMeuStatus = useCallback((s: StatusChat) => {
    const antes = meuStatusAtual.current;
    setStatusEscolhido((m) => ({ ...m, [meuId]: s }));
    void fetch('/api/chat/status', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: s }),
    }).then((r) => { if (!r.ok) throw new Error(); }).catch(() => {
      setStatusEscolhido((m) => ({ ...m, [meuId]: antes }));
      notificar('Não foi possível trocar o status.', 'erro');
    });
  }, [meuId, notificar]);

  /* Primeira carga: conversas, a lista de pessoas (nome e foto) e os status. */
  useEffect(() => {
    if (!ativo) return;
    void recarregar();
    void carregarStatus();
    void fetch('/api/usuarios/mencionaveis')
      .then((r) => (r.ok ? r.json() : []))
      .then((l: PessoaChat[]) => setPessoas(Array.isArray(l) ? l : []))
      .catch(() => {});
  }, [ativo, recarregar, carregarStatus]);

  /* Ao voltar para a aba do Radar, confere o que chegou enquanto estava fora. */
  useEffect(() => {
    if (!ativo) return;
    const aoVoltar = () => {
      if (document.visibilityState !== 'visible') return;
      void recarregar();
      emitir({ tipo: 'sincronizar' });
    };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => document.removeEventListener('visibilitychange', aoVoltar);
  }, [ativo, recarregar, emitir]);

  /* Sem tempo real: confere de tempos em tempos. */
  useEffect(() => {
    if (!ativo || tempoReal) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void recarregar();
    }, INTERVALO_SEM_TEMPO_REAL_MS);
    return () => clearInterval(t);
  }, [ativo, recarregar]);

  /* Com tempo real: escuta o canal da pessoa no Pusher. */
  useEffect(() => {
    if (!ativo || !tempoReal) return;
    let vivo = true;
    let desligar = () => {};
    void import('pusher-js').then(({ default: Pusher }) => {
      if (!vivo) return;
      const pusher = new Pusher(CHAVE_PUSHER, {
        cluster: CLUSTER_PUSHER,
        channelAuthorization: { endpoint: '/api/chat/tempo-real', transport: 'ajax' },
      });
      const canal = pusher.subscribe(canalDoUsuario(meuId));

      canal.bind(EVENTO_MENSAGEM, (d: { conversaId: string; mensagem?: MensagemUI }) => {
        const conhecida = estado.current.conversas?.find((c) => c.id === d.conversaId);
        if (!conhecida || !d.mensagem) {
          // A recarga compara com a lista anterior e avisa (som incluso) se for mensagem nova.
          void recarregar();
        } else {
          const nova = !conhecida.ultima || d.mensagem.criadaEm > conhecida.ultima.criadaEm;
          const contar = nova && d.mensagem.autorId !== meuId && d.mensagem.tipo === 'TEXTO'
            && !d.mensagem.apagada && !estaVendo(d.conversaId);
          aplicarMensagem(d.mensagem, contar);
          if (nova && !d.mensagem.apagada) avisarNova(conhecida, d.mensagem);
        }
        emitir({ tipo: 'mensagem', conversaId: d.conversaId, mensagem: d.mensagem });
      });
      canal.bind(EVENTO_CONVERSA, () => { void recarregar(); });
      // Demanda nova para mim: o canal é o mesmo do chat; quem cuida é a tela de demandas (App).
      canal.bind(EVENTO_DEMANDA_NOVA, (d: AvisoDemandaNova) => {
        window.dispatchEvent(new CustomEvent(EVENTO_NAVEGADOR_DEMANDA_NOVA, { detail: d }));
      });

      // Presença: quem está conectado, e trocas de status da equipe.
      type Membros = { each: (fn: (m: { id: string }) => void) => void };
      const presenca = pusher.subscribe(CANAL_PRESENCA);
      presenca.bind('pusher:subscription_succeeded', (membros: Membros) => {
        const ids = new Set<string>();
        membros.each((m) => ids.add(m.id));
        setConectados(ids);
      });
      presenca.bind('pusher:member_added', (m: { id: string }) => {
        setConectados((atual) => new Set(atual ?? []).add(m.id));
      });
      presenca.bind('pusher:member_removed', (m: { id: string }) => {
        setConectados((atual) => {
          const novo = new Set(atual ?? []);
          novo.delete(m.id);
          return novo;
        });
      });
      presenca.bind(EVENTO_STATUS, (d: { id: string; status: unknown }) => {
        if (ehStatusChat(d.status)) setStatusEscolhido((m) => ({ ...m, [d.id]: d.status as StatusChat }));
      });
      canal.bind(EVENTO_LIDA, (d: { conversaId: string }) => {
        setConversas((lista) => lista?.map((x) => (x.id === d.conversaId ? { ...x, naoLidas: 0, mencoes: 0 } : x)) ?? lista);
      });

      // Caiu e voltou a conexão: pode ter chegado algo no meio.
      let jaConectou = false;
      pusher.connection.bind('connected', () => {
        if (jaConectou) { void recarregar(); void carregarStatus(); emitir({ tipo: 'sincronizar' }); }
        jaConectou = true;
      });

      desligar = () => pusher.disconnect();
    });
    return () => { vivo = false; desligar(); };
  }, [ativo, meuId, recarregar, carregarStatus, emitir, aplicarMensagem, avisarNova, estaVendo]);

  const naoLidas = useMemo(
    () => (conversas ?? []).reduce((s, c) => s + (c.naoLidas > 0 ? c.naoLidas : 0), 0),
    [conversas],
  );

  /* Contador no ícone e no título da aba; pisca quando chega mensagem com a pessoa fora. */
  const { chamar } = useAvisoNaAba(ativo, naoLidas);
  chamarNaAba.current = chamar;

  const avatares = useMemo(() => new Map(pessoas.map((p) => [p.id, p.avatar])), [pessoas]);
  const avatarDe = useCallback((id: string) => avatares.get(id) ?? null, [avatares]);

  const valor = useMemo<Contexto>(() => ({
    ativo, meuId, podeApagarConversas, tempoReal, conversas, naoLidas, pessoas, avatarDe, aberta, setAberta, bandeja, setBandeja,
    som, setSom, recarregar, guardarConversa, tirarConversa, registrarEnviada, marcarLida, ouvir,
    statusDe, meuStatus, setMeuStatus,
    chamadaRecebida, fecharChamada,
    abrirConversa, janelas, fecharJanela, minimizarJanela, maximizarJanela, moverJanela, trazerJanela, setLimiteJanelas, limiteJanelas, computador, ampla, setAmpla,
  }), [ativo, meuId, podeApagarConversas, conversas, naoLidas, pessoas, avatarDe, aberta, bandeja, setBandeja, som, setSom, recarregar, guardarConversa,
    tirarConversa, registrarEnviada, marcarLida, ouvir, statusDe, meuStatus, setMeuStatus,
    abrirConversa, janelas, fecharJanela, minimizarJanela, maximizarJanela, moverJanela, trazerJanela, limiteJanelas, computador, ampla,
    setAmpla, chamadaRecebida, fecharChamada]);

  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}
