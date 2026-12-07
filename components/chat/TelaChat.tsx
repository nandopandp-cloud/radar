'use client';

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Avatar } from '@/components/Avatar';
import { useDialogo } from '@/components/Dialogo';
import {
  IconeBalao, IconeBusca, IconeEnviar, IconeEquipe, IconeEsquerda, IconeLapis, IconeLixeira, IconeMais,
  IconeUsuarioMais, IconeX,
} from '@/components/icones';
import { ModalGrupo } from '@/components/chat/ModalGrupo';
import { ModalPessoas } from '@/components/chat/ModalPessoas';
import { useChat, type AvisoChat } from '@/components/chat/ProvedorChat';
import {
  outraPessoa, previaDaMensagem, TAMANHO_MAXIMO_MENSAGEM, tituloDaConversa,
  type ConversaUI, type MensagemUI,
} from '@/lib/chat';
import type { Notificar } from '@/lib/tipos';

/** Sem tempo real, a conversa aberta confere edições e mensagens novas neste ritmo. */
const INTERVALO_CONVERSA_MS = 10_000;
/** Mensagens seguidas da mesma pessoa, dentro deste intervalo, viram um bloco só. */
const JUNTAR_MS = 5 * 60_000;

export function TelaChat({ notificar }: { notificar: Notificar }) {
  const chat = useChat();
  const [busca, setBusca] = useState('');
  const [modal, setModal] = useState<'direta' | 'grupo' | null>(null);

  if (!chat) return null;
  const { conversas, meuId, aberta, setAberta } = chat;
  const atual = conversas?.find((c) => c.id === aberta) ?? null;

  const termo = busca.trim().toLocaleLowerCase('pt-BR');
  const visiveis = (conversas ?? []).filter((c) => (
    !termo || tituloDaConversa(c, meuId).toLocaleLowerCase('pt-BR').includes(termo)
  ));

  async function abrirDireta(ids: string[]) {
    const res = await fetch('/api/chat/conversas', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tipo: 'DIRETA', usuarioId: ids[0] }),
    });
    const dados = await res.json().catch(() => null);
    if (!res.ok) { notificar(dados?.erro ?? 'Não foi possível abrir a conversa.', 'erro'); return false; }
    chat!.guardarConversa(dados);
    setAberta(dados.id);
  }

  async function criarGrupo(ids: string[], nome: string) {
    const res = await fetch('/api/chat/conversas', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tipo: 'GRUPO', nome, membros: ids }),
    });
    const dados = await res.json().catch(() => null);
    if (!res.ok) { notificar(dados?.erro ?? 'Não foi possível criar o grupo.', 'erro'); return false; }
    chat!.guardarConversa(dados);
    setAberta(dados.id);
    notificar(`Grupo "${nome}" criado.`, 'ok');
  }

  return (
    <div className={`chat${atual ? ' chat-com-aberta' : ''}`}>
      <aside className="chat-lista">
        <div className="chat-lista-topo">
          <h1 className="saudacao">Conversas</h1>
          <div className="chat-lista-botoes">
            <button className="btn btn-primario btn-pequeno" onClick={() => setModal('direta')}>
              <IconeMais size={15} /> Conversa
            </button>
            <button className="btn btn-secundario btn-pequeno" onClick={() => setModal('grupo')}>
              <IconeUsuarioMais size={15} /> Grupo
            </button>
          </div>
        </div>
        <div className="arq-busca arq-busca-lateral chat-busca">
          <IconeBusca size={15} />
          <input
            className="entrada"
            placeholder="Buscar conversa…"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>

        <ul className="chat-itens">
          {conversas === null ? (
            <li className="vazio"><p className="vazio-texto">Carregando…</p></li>
          ) : visiveis.length === 0 ? (
            <li className="vazio">
              <p className="vazio-texto">
                {termo ? 'Nenhuma conversa com esse nome.' : 'Nenhuma conversa ainda. Comece uma com alguém da equipe ou crie um grupo.'}
              </p>
            </li>
          ) : visiveis.map((c) => (
            <li key={c.id}>
              <button
                className={`chat-item${c.id === aberta ? ' ativa' : ''}${c.naoLidas > 0 ? ' nao-lida' : ''}`}
                onClick={() => setAberta(c.id)}
              >
                <FotoConversa conversa={c} />
                <span className="chat-item-texto">
                  <span className="chat-item-linha">
                    <span className="chat-item-nome">{tituloDaConversa(c, meuId)}</span>
                    <span className="chat-item-hora">{horaCurta(c.ultima?.criadaEm ?? c.ultimaEm)}</span>
                  </span>
                  <span className="chat-item-linha">
                    <span className="chat-item-previa">{previaDaMensagem(c.ultima, meuId, c.tipo === 'GRUPO')}</span>
                    {c.naoLidas > 0 && <span className="chat-item-conta">{c.naoLidas > 99 ? '99+' : c.naoLidas}</span>}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <section className="chat-painel">
        {atual ? (
          <Conversa key={atual.id} conversa={atual} notificar={notificar} />
        ) : (
          <div className="chat-vazio">
            <IconeBalao size={34} />
            <p className="vazio-titulo">Escolha uma conversa</p>
            <p className="vazio-texto">Ou comece uma nova com alguém da equipe.</p>
          </div>
        )}
      </section>

      {modal === 'direta' && (
        <ModalPessoas
          titulo="Nova conversa"
          subtitulo="Escolha com quem conversar."
          pessoas={chat.pessoas}
          excluir={[meuId]}
          multiplo={false}
          aoFechar={() => setModal(null)}
          aoConfirmar={abrirDireta}
        />
      )}
      {modal === 'grupo' && (
        <ModalPessoas
          titulo="Novo grupo"
          subtitulo="Você será o administrador: pode renomear, adicionar e remover pessoas."
          pessoas={chat.pessoas}
          excluir={[meuId]}
          multiplo
          pedirNome
          rotuloConfirmar="Criar grupo"
          aoFechar={() => setModal(null)}
          aoConfirmar={criarGrupo}
        />
      )}
    </div>
  );
}

function FotoConversa({ conversa }: { conversa: ConversaUI }) {
  const chat = useChat()!;
  if (conversa.tipo === 'GRUPO') {
    return <span className="avatar chat-avatar-grupo"><IconeEquipe size={18} /></span>;
  }
  const outra = outraPessoa(conversa, chat.meuId);
  return <Avatar nome={outra?.nome ?? '?'} avatar={outra ? chat.avatarDe(outra.id) : null} />;
}

/* ── Conversa aberta ───────────────────────────────────────────────────── */

function Conversa({ conversa, notificar }: { conversa: ConversaUI; notificar: Notificar }) {
  const chat = useChat()!;
  const { confirmar } = useDialogo();
  // Funções estáveis do provedor: depender delas não refaz os efeitos a cada mensagem.
  const { meuId, marcarLida, ouvir } = chat;
  const grupo = conversa.tipo === 'GRUPO';
  const outra = outraPessoa(conversa, meuId);
  const bloqueada = !grupo && (!outra || !outra.ativo);

  const [mensagens, setMensagens] = useState<MensagemUI[] | null>(null);
  const [temMais, setTemMais] = useState(false);
  const [carregandoAntigas, setCarregandoAntigas] = useState(false);
  const [texto, setTexto] = useState('');
  const [editando, setEditando] = useState<MensagemUI | null>(null);
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [detalhes, setDetalhes] = useState(false);
  const [novasAbaixo, setNovasAbaixo] = useState(false);

  const rolagem = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  /** Como manter a rolagem depois de mudar a lista: ir ao fim, preservar a posição, ou nada. */
  const ajuste = useRef<{ tipo: 'fim' } | { tipo: 'manter'; altura: number; topo: number } | null>({ tipo: 'fim' });
  const ultimaSinc = useRef<string | null>(null);
  const lista = useRef<MensagemUI[] | null>(null);
  lista.current = mensagens;

  const pertoDoFim = () => {
    const el = rolagem.current;
    return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 140;
  };

  /** Junta mensagens novas ou alteradas à lista, sem repetir. */
  const juntar = useCallback((chegadas: MensagemUI[]) => {
    if (chegadas.length === 0) return;
    const fim = pertoDoFim();
    setMensagens((atuais) => {
      let base = atuais ?? [];
      for (const m of chegadas) {
        // A minha mensagem que chegou pelo tempo real antes da resposta do envio.
        const pendente = m.autorId === meuId && base.find((x) => x.pendente && x.texto === m.texto);
        if (pendente) base = base.filter((x) => x !== pendente);
        const i = base.findIndex((x) => x.id === m.id);
        base = i >= 0 ? base.map((x, j) => (j === i ? m : x)) : [...base, m];
      }
      return [...base].sort((a, b) => a.criadaEm.localeCompare(b.criadaEm));
    });
    const novaDeOutro = chegadas.some((m) => m.autorId !== meuId && !lista.current?.some((x) => x.id === m.id));
    if (fim || !novaDeOutro) ajuste.current = { tipo: 'fim' };
    else setNovasAbaixo(true);
    // Chegou de outra pessoa com a conversa à vista: já foi lida, mesmo antes de a lista saber.
    if (novaDeOutro && document.visibilityState === 'visible') marcarLida(conversa.id, true);
  }, [meuId, marcarLida, conversa.id]);

  /* Abre a conversa: últimas mensagens. */
  useEffect(() => {
    let vivo = true;
    (async () => {
      const res = await fetch(`/api/chat/conversas/${conversa.id}/mensagens`).catch(() => null);
      const dados = await res?.json().catch(() => null);
      if (!vivo) return;
      if (!res?.ok || !dados) { notificar(dados?.erro ?? 'Não foi possível abrir a conversa.', 'erro'); setMensagens([]); return; }
      ajuste.current = { tipo: 'fim' };
      setMensagens(dados.mensagens);
      setTemMais(dados.temMais);
      ultimaSinc.current = new Date().toISOString();
      chat.marcarLida(conversa.id);
      campo.current?.focus();
    })();
    return () => { vivo = false; };
    // Só ao trocar de conversa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversa.id]);

  /** Busca o que mudou desde a última conferência. */
  const sincronizar = useCallback(async () => {
    const desde = ultimaSinc.current;
    if (!desde) return;
    // Uma folga de segundos cobre relógios diferentes entre navegador e servidor.
    const ref = new Date(new Date(desde).getTime() - 5000).toISOString();
    const inicio = new Date().toISOString();
    const res = await fetch(`/api/chat/conversas/${conversa.id}/mensagens?depois=${encodeURIComponent(ref)}`).catch(() => null);
    if (!res?.ok) return;
    const dados = await res.json().catch(() => null);
    if (!dados?.mensagens) return;
    ultimaSinc.current = inicio;
    // Só o que é novo ou mudou de fato: a folga de segundos traz repetidas.
    const atuais = new Map((lista.current ?? []).map((m) => [m.id, m]));
    juntar((dados.mensagens as MensagemUI[]).filter((m) => {
      const velha = atuais.get(m.id);
      return !velha || velha.editadaEm !== m.editadaEm || velha.apagada !== m.apagada;
    }));
  }, [conversa.id, juntar]);

  /* Avisos do provedor: mensagem nova/alterada ou "confira de novo". */
  useEffect(() => ouvir((a: AvisoChat) => {
    if (a.tipo === 'sincronizar') { void sincronizar(); return; }
    if (a.conversaId !== conversa.id) return;
    if (a.mensagem) juntar([a.mensagem]);
    else void sincronizar();
  }), [ouvir, conversa.id, juntar, sincronizar]);

  /* Sem tempo real: a conversa aberta confere sozinha de tempos em tempos. */
  useEffect(() => {
    if (chat.tempoReal) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void sincronizar();
    }, INTERVALO_CONVERSA_MS);
    return () => clearInterval(t);
  }, [chat.tempoReal, sincronizar]);

  /* Chegou mensagem enquanto ela estava aberta: continua lida. */
  useEffect(() => {
    if (conversa.naoLidas > 0 && mensagens && document.visibilityState === 'visible') marcarLida(conversa.id);
  }, [conversa.naoLidas, conversa.id, mensagens, marcarLida]);

  /* Rolagem depois de cada mudança na lista. */
  useLayoutEffect(() => {
    const el = rolagem.current;
    const a = ajuste.current;
    if (!el || !a) return;
    if (a.tipo === 'fim') el.scrollTop = el.scrollHeight;
    else el.scrollTop = el.scrollHeight - a.altura + a.topo;
    ajuste.current = null;
  }, [mensagens]);

  async function carregarAntigas() {
    const primeira = mensagens?.find((m) => !m.pendente);
    if (!primeira || carregandoAntigas) return;
    setCarregandoAntigas(true);
    const res = await fetch(`/api/chat/conversas/${conversa.id}/mensagens?antes=${encodeURIComponent(primeira.criadaEm)}`).catch(() => null);
    const dados = await res?.json().catch(() => null);
    setCarregandoAntigas(false);
    if (!res?.ok || !dados) return;
    const el = rolagem.current;
    ajuste.current = { tipo: 'manter', altura: el?.scrollHeight ?? 0, topo: el?.scrollTop ?? 0 };
    setMensagens((atuais) => {
      const ids = new Set((atuais ?? []).map((m) => m.id));
      return [...dados.mensagens.filter((m: MensagemUI) => !ids.has(m.id)), ...(atuais ?? [])];
    });
    setTemMais(dados.temMais);
  }

  async function enviar() {
    const limpo = texto.trim();
    if (!limpo || bloqueada) return;
    if (limpo.length > TAMANHO_MAXIMO_MENSAGEM) {
      notificar(`A mensagem pode ter no máximo ${TAMANHO_MAXIMO_MENSAGEM} caracteres.`, 'erro');
      return;
    }
    if (editando) { await salvarEdicao(limpo); return; }

    const temporaria: MensagemUI = {
      id: `tmp-${Date.now()}-${Math.random()}`,
      conversaId: conversa.id,
      autorId: meuId,
      autorNome: null,
      texto: limpo,
      tipo: 'TEXTO',
      criadaEm: new Date().toISOString(),
      editadaEm: null,
      apagada: false,
      pendente: true,
    };
    setTexto('');
    ajuste.current = { tipo: 'fim' };
    setMensagens((m) => [...(m ?? []), temporaria]);

    const res = await fetch(`/api/chat/conversas/${conversa.id}/mensagens`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ texto: limpo }),
    }).catch(() => null);
    const dados = await res?.json().catch(() => null);
    if (!res?.ok || !dados) {
      setMensagens((m) => (m ?? []).filter((x) => x.id !== temporaria.id));
      setTexto((t) => t || limpo);
      notificar(dados?.erro ?? 'A mensagem não foi enviada. Confira a conexão e tente de novo.', 'erro');
      return;
    }
    setMensagens((m) => {
      const sem = (m ?? []).filter((x) => x.id !== temporaria.id && x.id !== dados.id);
      return [...sem, dados].sort((a, b) => a.criadaEm.localeCompare(b.criadaEm));
    });
    chat.registrarEnviada(dados);
  }

  async function salvarEdicao(novo: string) {
    const alvo = editando!;
    if (novo === alvo.texto) { cancelarEdicao(); return; }
    const res = await fetch(`/api/chat/mensagens/${alvo.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ texto: novo }),
    }).catch(() => null);
    const dados = await res?.json().catch(() => null);
    if (!res?.ok || !dados) { notificar(dados?.erro ?? 'Não foi possível editar.', 'erro'); return; }
    setMensagens((m) => (m ?? []).map((x) => (x.id === dados.id ? dados : x)));
    chat.registrarEnviada(dados);
    cancelarEdicao();
  }

  function comecarEdicao(m: MensagemUI) {
    setEditando(m);
    setTexto(m.texto);
    setSelecionada(null);
    setTimeout(() => {
      const el = campo.current;
      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    }, 0);
  }

  function cancelarEdicao() {
    setEditando(null);
    setTexto('');
  }

  async function apagar(m: MensagemUI) {
    setSelecionada(null);
    const ok = await confirmar({
      titulo: 'Apagar mensagem?',
      mensagem: 'Ela some para todos na conversa e fica o aviso "mensagem apagada".',
      confirmar: 'Apagar',
      tom: 'perigo',
    });
    if (!ok) return;
    const res = await fetch(`/api/chat/mensagens/${m.id}`, { method: 'DELETE' }).catch(() => null);
    const dados = await res?.json().catch(() => null);
    if (!res?.ok || !dados) { notificar(dados?.erro ?? 'Não foi possível apagar.', 'erro'); return; }
    setMensagens((lista) => (lista ?? []).map((x) => (x.id === dados.id ? dados : x)));
    chat.registrarEnviada(dados);
  }

  /* O campo cresce com o texto até umas seis linhas. */
  useLayoutEffect(() => {
    const el = campo.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 148)}px`;
  }, [texto]);

  const blocos = useMemo(() => agrupar(mensagens ?? []), [mensagens]);
  const titulo = tituloDaConversa(conversa, meuId);

  return (
    <div className="chat-conversa">
      <header className="chat-conversa-topo">
        <button className="btn-icone chat-voltar" onClick={() => chat.setAberta(null)} aria-label="Voltar para as conversas">
          <IconeEsquerda size={20} />
        </button>
        <FotoConversa conversa={conversa} />
        <div className="chat-conversa-nome">
          <div className="chat-conversa-titulo" title={titulo}>{titulo}</div>
          <div className="chat-conversa-sub">
            {grupo
              ? conversa.participantes.map((p) => (p.id === meuId ? 'você' : p.nome.split(' ')[0])).join(', ')
              : bloqueada ? 'Conta desativada no Radar' : 'Conversa direta'}
          </div>
        </div>
        {grupo && (
          <button className="btn btn-secundario btn-pequeno" onClick={() => setDetalhes(true)}>
            <IconeEquipe size={15} /> Detalhes
          </button>
        )}
      </header>

      <div
        className="chat-mensagens"
        ref={rolagem}
        onScroll={() => { if (novasAbaixo && pertoDoFim()) setNovasAbaixo(false); }}
        onClick={() => setSelecionada(null)}
      >
        {temMais && (
          <div className="chat-antigas">
            <button className="btn btn-plano btn-pequeno" onClick={() => void carregarAntigas()} disabled={carregandoAntigas}>
              {carregandoAntigas ? 'Carregando…' : 'Carregar mensagens anteriores'}
            </button>
          </div>
        )}
        {mensagens === null ? (
          <div className="vazio"><p className="vazio-texto">Carregando…</p></div>
        ) : mensagens.length === 0 ? (
          <div className="vazio">
            <p className="vazio-texto">{grupo ? 'Nenhuma mensagem no grupo ainda.' : `Diga um oi para ${titulo.split(' ')[0]}.`}</p>
          </div>
        ) : blocos.map((b) => (
          <Fragment key={b.chave}>
            {b.dia && <div className="chat-dia"><span>{b.dia}</span></div>}
            {b.mensagem.tipo === 'SISTEMA' ? (
              <div className="chat-sistema"><span>{b.mensagem.texto}</span></div>
            ) : (
              <Balao
                m={b.mensagem}
                minha={b.mensagem.autorId === meuId}
                grupo={grupo}
                continua={b.continua}
                selecionada={selecionada === b.mensagem.id}
                avatar={b.mensagem.autorId ? chat.avatarDe(b.mensagem.autorId) : null}
                aoSelecionar={() => setSelecionada((s) => (s === b.mensagem.id ? null : b.mensagem.id))}
                aoEditar={() => comecarEdicao(b.mensagem)}
                aoApagar={() => void apagar(b.mensagem)}
              />
            )}
          </Fragment>
        ))}
      </div>

      {novasAbaixo && (
        <button
          className="chat-novas"
          onClick={() => {
            const el = rolagem.current;
            if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
            setNovasAbaixo(false);
          }}
        >
          Novas mensagens ↓
        </button>
      )}

      {bloqueada ? (
        <div className="chat-bloqueada">Esta pessoa não está mais ativa no Radar. Não dá para mandar novas mensagens.</div>
      ) : (
        <div className="chat-escrever">
          {editando && (
            <div className="chat-editando">
              <IconeLapis size={14} />
              <span>Editando mensagem</span>
              <button className="btn-icone" onClick={cancelarEdicao} aria-label="Cancelar edição">
                <IconeX size={15} />
              </button>
            </div>
          )}
          <div className="chat-escrever-linha">
            <textarea
              ref={campo}
              className="entrada chat-campo"
              rows={1}
              placeholder={grupo ? `Mensagem para ${titulo}` : `Mensagem para ${titulo.split(' ')[0]}`}
              value={texto}
              maxLength={TAMANHO_MAXIMO_MENSAGEM}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void enviar();
                }
                if (e.key === 'Escape' && editando) { e.preventDefault(); cancelarEdicao(); }
              }}
            />
            <button
              className="btn btn-primario chat-enviar"
              onClick={() => void enviar()}
              disabled={!texto.trim()}
              aria-label={editando ? 'Salvar edição' : 'Enviar'}
            >
              <IconeEnviar size={17} />
            </button>
          </div>
          <div className="chat-dica">Enter envia · Shift+Enter quebra a linha</div>
        </div>
      )}

      {detalhes && grupo && (
        <ModalGrupo conversa={conversa} notificar={notificar} aoFechar={() => setDetalhes(false)} />
      )}
    </div>
  );
}

function Balao({
  m, minha, grupo, continua, selecionada, avatar, aoSelecionar, aoEditar, aoApagar,
}: {
  m: MensagemUI;
  minha: boolean;
  grupo: boolean;
  continua: boolean;
  selecionada: boolean;
  avatar: string | null;
  aoSelecionar: () => void;
  aoEditar: () => void;
  aoApagar: () => void;
}) {
  const comAcoes = minha && !m.apagada && !m.pendente;
  return (
    <div className={`chat-msg${minha ? ' minha' : ''}${continua ? ' continua' : ''}${selecionada ? ' selecionada' : ''}`}>
      {grupo && !minha && (
        <span className="chat-msg-foto">
          {!continua && <Avatar nome={m.autorNome ?? '?'} avatar={avatar} tamanho="sm" />}
        </span>
      )}
      <div
        className={`chat-balao${m.apagada ? ' apagada' : ''}${m.pendente ? ' pendente' : ''}`}
        onClick={(e) => { if (comAcoes) { e.stopPropagation(); aoSelecionar(); } }}
      >
        {grupo && !minha && !continua && <div className="chat-autor">{m.autorNome ?? 'Ex-membro'}</div>}
        <div className="chat-texto">{m.apagada ? 'Mensagem apagada' : comLinks(m.texto)}</div>
        <div className="chat-hora">
          {m.editadaEm && !m.apagada ? 'editada · ' : ''}
          {m.pendente ? 'enviando…' : hora(m.criadaEm)}
        </div>
      </div>
      {comAcoes && (
        <div className="chat-acoes">
          <button className="btn-icone" onClick={aoEditar} aria-label="Editar mensagem" title="Editar">
            <IconeLapis size={15} />
          </button>
          <button className="btn-icone" onClick={aoApagar} aria-label="Apagar mensagem" title="Apagar">
            <IconeLixeira size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

/* ── Apoio ─────────────────────────────────────────────────────────────── */

type Bloco = { chave: string; mensagem: MensagemUI; dia: string | null; continua: boolean };

/** Marca onde começa cada dia e quais mensagens continuam o bloco da anterior. */
function agrupar(mensagens: MensagemUI[]): Bloco[] {
  let diaAnterior = '';
  let anterior: MensagemUI | null = null;
  return mensagens.map((m) => {
    const data = new Date(m.criadaEm);
    const dia = data.toDateString();
    const novoDia = dia !== diaAnterior;
    const continua = !novoDia && anterior !== null && anterior.tipo === 'TEXTO' && m.tipo === 'TEXTO'
      && anterior.autorId === m.autorId
      && data.getTime() - new Date(anterior.criadaEm).getTime() < JUNTAR_MS;
    diaAnterior = dia;
    anterior = m;
    return { chave: m.id, mensagem: m, dia: novoDia ? rotuloDoDia(data) : null, continua };
  });
}

function rotuloDoDia(d: Date): string {
  const hoje = new Date();
  const ontem = new Date();
  ontem.setDate(hoje.getDate() - 1);
  if (d.toDateString() === hoje.toDateString()) return 'Hoje';
  if (d.toDateString() === ontem.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', {
    weekday: 'long', day: 'numeric', month: 'long',
    ...(d.getFullYear() !== hoje.getFullYear() ? { year: 'numeric' } : {}),
  });
}

function hora(iso: string): string {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

/** Hora para a lista: hoje mostra a hora; antes, a data curta. */
function horaCurta(iso: string): string {
  const d = new Date(iso);
  const hoje = new Date();
  if (d.toDateString() === hoje.toDateString()) return hora(iso);
  const ontem = new Date();
  ontem.setDate(hoje.getDate() - 1);
  if (d.toDateString() === ontem.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

const LINK = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g;

/** Endereços viram links clicáveis; o resto continua texto puro (sem HTML). */
function comLinks(texto: string): React.ReactNode[] {
  return texto.split(LINK).map((parte, i) => (
    i % 2 === 1
      ? <a key={i} href={parte} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>{parte}</a>
      : parte
  ));
}
