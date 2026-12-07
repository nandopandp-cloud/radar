'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  canalDoUsuario, EVENTO_CONVERSA, EVENTO_LIDA, EVENTO_MENSAGEM, previaDaMensagem, tituloDaConversa,
  type ConversaUI, type MensagemUI, type PessoaChat,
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
  tempoReal: boolean;
  conversas: ConversaUI[] | null;
  naoLidas: number;
  pessoas: PessoaChat[];
  avatarDe: (id: string) => string | null;
  aberta: string | null;
  setAberta: (id: string | null) => void;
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
};

const Ctx = createContext<Contexto | null>(null);

export function useChat(): Contexto | null {
  return useContext(Ctx);
}

const CHAVE_BANDEJA = 'radar:chat-bandeja';
const CHAVE_SOM = 'radar:chat-som';

export function ProvedorChat({
  ativo,
  meuId,
  notificar,
  children,
}: {
  ativo: boolean;
  meuId: string;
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
  const [aberta, setAberta] = useState<string | null>(null);
  const ouvintes = useRef(new Set<(a: AvisoChat) => void>());
  const avisar = useRef(notificar);
  avisar.current = notificar;
  const estado = useRef({ telaAberta, aberta, conversas });
  estado.current = { telaAberta, aberta, conversas };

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
    return e.telaAberta && e.aberta === conversaId && document.visibilityState === 'visible';
  }, []);

  const avisarNova = useCallback((c: ConversaUI, m: MensagemUI) => {
    if (m.autorId === meuId || m.tipo === 'SISTEMA' || estaVendo(c.id)) return;
    const titulo = tituloDaConversa(c, meuId);
    const previa = previaDaMensagem(m, meuId, c.tipo === 'GRUPO');
    const curta = previa.length > 90 ? `${previa.slice(0, 90)}…` : previa;
    avisar.current(c.tipo === 'GRUPO' ? `${titulo} · ${curta}` : `${titulo}: ${curta}`, 'info');
    if (somLigado.current && primeiraAbaATocar(m.id)) tocarSomDeMensagem();
    const quem = m.autorNome?.split(' ')[0];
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
  }, []);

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
      };
      return [atualizada, ...lista.filter((x) => x.id !== c.id)]
        .sort((a, b) => b.ultimaEm.localeCompare(a.ultimaEm));
    });
  }, []);

  const registrarEnviada = useCallback((m: MensagemUI) => aplicarMensagem(m, false), [aplicarMensagem]);

  const marcarLida = useCallback((conversaId: string, forcar = false) => {
    const c = estado.current.conversas?.find((x) => x.id === conversaId);
    if (!c || (c.naoLidas === 0 && !forcar)) return;
    setConversas((lista) => lista?.map((x) => (x.id === conversaId ? { ...x, naoLidas: 0 } : x)) ?? lista);
    void fetch(`/api/chat/conversas/${conversaId}/lida`, { method: 'POST' }).catch(() => {});
  }, []);

  /* Primeira carga: conversas e a lista de pessoas (nome e foto). */
  useEffect(() => {
    if (!ativo) return;
    void recarregar();
    void fetch('/api/usuarios/mencionaveis')
      .then((r) => (r.ok ? r.json() : []))
      .then((l: PessoaChat[]) => setPessoas(Array.isArray(l) ? l : []))
      .catch(() => {});
  }, [ativo, recarregar]);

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
      canal.bind(EVENTO_LIDA, (d: { conversaId: string }) => {
        setConversas((lista) => lista?.map((x) => (x.id === d.conversaId ? { ...x, naoLidas: 0 } : x)) ?? lista);
      });

      // Caiu e voltou a conexão: pode ter chegado algo no meio.
      let jaConectou = false;
      pusher.connection.bind('connected', () => {
        if (jaConectou) { void recarregar(); emitir({ tipo: 'sincronizar' }); }
        jaConectou = true;
      });

      desligar = () => pusher.disconnect();
    });
    return () => { vivo = false; desligar(); };
  }, [ativo, meuId, recarregar, emitir, aplicarMensagem, avisarNova, estaVendo]);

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
    ativo, meuId, tempoReal, conversas, naoLidas, pessoas, avatarDe, aberta, setAberta, bandeja, setBandeja,
    som, setSom, recarregar, guardarConversa, tirarConversa, registrarEnviada, marcarLida, ouvir,
  }), [ativo, meuId, conversas, naoLidas, pessoas, avatarDe, aberta, bandeja, setBandeja, som, setSom, recarregar, guardarConversa,
    tirarConversa, registrarEnviada, marcarLida, ouvir]);

  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}
