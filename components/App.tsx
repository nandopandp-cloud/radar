'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Casca, type Aba } from '@/components/Casca';
import { carregarListaDemandas } from '@/lib/lista-demandas';
import { TelaPainel } from '@/components/TelaPainel';
import { TelaCalendario } from '@/components/TelaCalendario';
import { TelaDemandas } from '@/components/TelaDemandas';
import { TelaAlertas } from '@/components/TelaAlertas';
import { TelaEquipe } from '@/components/TelaEquipe';
import { TelaArquivos } from '@/components/TelaArquivos';
import { TelaPerfil } from '@/components/TelaPerfil';
import { TelaVpn } from '@/components/TelaVpn';
import { GavetaDemanda } from '@/components/GavetaDemanda';
import { ModalNovaDemanda } from '@/components/ModalNovaDemanda';
import { ModalDia } from '@/components/ModalDia';
import { GavetaOfensiva, ModalOfensiva } from '@/components/OfensivaRadar';
import { ProvedorDialogo } from '@/components/Dialogo';
import { ProvedorEdicaoGoogle } from '@/components/EdicaoGoogle';
import { ProvedorChat } from '@/components/chat/ProvedorChat';
import { BandejaChat } from '@/components/chat/BandejaChat';
import { ProvedorNovidades } from '@/components/NovidadesDemandas';
import {
  EVENTO_NAVEGADOR_DEMANDA_NOVA, fraseDaNovidade, type AvisoDemandaNova, type NovidadeUI,
} from '@/lib/novidades';
import { metaAtual, type Ofensiva } from '@/lib/ofensiva';
import { paraDiaISO } from '@/lib/datas';
import { situacaoDe } from '@/lib/dominio';
import type { Demanda, SessaoUI, Toast, Usuario } from '@/lib/tipos';
import { podeEditarDemanda } from '@/lib/permissoes';
import { calcularPrevistas, type RecorrenciaLista } from '@/lib/previstas';

/** Abas que existem na URL. Vale conferir: ?aba= vem de fora e pode vir torto. */
const ABAS: Aba[] = [
  'painel', 'calendario', 'demandas', 'arquivos', 'alertas', 'equipe', 'vpn', 'perfil',
];

export function App({ sessao }: { sessao: SessaoUI }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const hoje = paraDiaISO();
  const inicio = new Date(`${hoje}T00:00:00Z`);

  // Admin entra pelo painel, que é sua primeira aba; analista, pelo calendário.
  const abaPadrao: Aba = sessao.perfil === 'ADMIN' ? 'painel' : 'calendario';

  /*
   * A aba vive na URL (?aba=), não só em memória: assim recarregar a página
   * mantém onde a pessoa estava, e voltar/avançar do navegador funciona.
   * Guardar em localStorage resolveria só o reload, e ainda faria duas abas
   * do mesmo Radar disputarem o mesmo valor.
   */
  const abaDaUrl = searchParams.get('aba');
  const aba: Aba =
    abaDaUrl && (ABAS as string[]).includes(abaDaUrl)
      // Abas restritas a admin não valem para analista, nem vindas da URL.
      && !(['painel', 'alertas', 'equipe'].includes(abaDaUrl) && sessao.perfil !== 'ADMIN')
      // Documentos: só para quem tem a área liberada ou recebeu algo compartilhado.
      && !(abaDaUrl === 'arquivos' && !sessao.documentos)
      // Radar VPN: só para quem cuida do módulo.
      && !(abaDaUrl === 'vpn' && !sessao.vpn)
      ? (abaDaUrl as Aba)
      : abaPadrao;

  const setAba = useCallback(
    (proxima: Aba) => {
      if (proxima === aba) return;
      const params = new URLSearchParams(searchParams.toString());
      params.set('aba', proxima);
      // `push`, e não `replace`: como a aba está na URL, o esperado é que o
      // botão Voltar leve à aba anterior. O guarda acima evita empilhar
      // entradas idênticas quando se clica duas vezes na mesma aba.
      router.push(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [router, pathname, searchParams, aba],
  );
  const [ano, setAno] = useState(inicio.getUTCFullYear());
  const [mes, setMes] = useState(inicio.getUTCMonth());
  const [diaSelecionado, setDiaSelecionado] = useState(hoje);

  const [demandas, setDemandas] = useState<Demanda[]>([]);
  const [equipe, setEquipe] = useState<Usuario[]>([]);
  const [regras, setRegras] = useState<RecorrenciaLista[]>([]);
  const [autorFiltro, setAutorFiltro] = useState('TODOS');
  const [carregando, setCarregando] = useState(true);

  const [detalhe, setDetalhe] = useState<Demanda | null>(null);
  const [novaEm, setNovaEm] = useState<string | null>(null);
  /** Série aberta para edição, a partir de qualquer ocorrência dela. */
  const [regraEditada, setRegraEditada] = useState<string | null>(null);
  const [diaAberto, setDiaAberto] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [ofensiva, setOfensiva] = useState<Ofensiva | null>(null);
  const [ofensivaAberta, setOfensivaAberta] = useState(false);
  /** Comemoração quando o dia acabou de entrar na contagem. */
  const [brinde, setBrinde] = useState<number | null>(null);
  const [seloPulsando, setSeloPulsando] = useState(false);

  const notificar = useCallback((texto: string, tipo: Toast['tipo'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, texto, tipo }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const carregar = useCallback(async (): Promise<void> => {
    try {
      const autorId = sessao.perfil === 'ADMIN' && autorFiltro !== 'TODOS' ? autorFiltro : null;

      // A lista da equipe é restrita a administradores — nem pedimos como analista.
      const ehAdmin = sessao.perfil === 'ADMIN';
      // Ofensiva é um recurso de analista — admin não acumula nem vê contagem.
      // A lista fica guardada no navegador: do banco vem só o que mudou.
      const [lista, re, ro, rr] = await Promise.all([
        carregarListaDemandas(sessao.id, autorId),
        ehAdmin ? fetch('/api/usuarios') : Promise.resolve(null),
        ehAdmin ? Promise.resolve(null) : fetch('/api/ofensiva'),
        fetch('/api/recorrencias'),
      ]);
      // Sem as regras o calendário só perde as previstas; não vale um erro.
      if (rr.ok) setRegras(await rr.json());
      setDemandas(lista);
      if (re?.ok) setEquipe(await re.json());
      if (ro?.ok) {
        const nova: Ofensiva = await ro.json();
        /*
         * O dia virou "contado" agora: comemora. Compara com o estado anterior
         * em vez de olhar só `hojeConta`, senão a festa repetiria a cada
         * recarga do dia inteiro.
         */
        setOfensiva((antes) => {
          if (antes && !antes.hojeConta && nova.hojeConta) {
            setBrinde(nova.atual);
            setSeloPulsando(true);
            setTimeout(() => setSeloPulsando(false), 1400);
          }
          return nova;
        });
      }

      // Mantém a gaveta em sincronia após uma edição.
      setDetalhe((atual) => (atual ? lista.find((d) => d.id === atual.id) ?? null : null));
    } catch (e) {
      notificar(e instanceof Error ? e.message : 'Erro ao carregar.', 'erro');
    } finally {
      setCarregando(false);
    }
  }, [notificar, autorFiltro, sessao.perfil, sessao.id]);

  useEffect(() => { void carregar(); }, [carregar]);

  /* ── Demandas novas para mim (selo na barra lateral e nos cartões) ── */
  const [novidades, setNovidades] = useState<NovidadeUI[]>([]);
  const carregarNovidades = useCallback(async (): Promise<NovidadeUI[] | null> => {
    const res = await fetch('/api/demandas/novidades', { cache: 'no-store' }).catch(() => null);
    const lista = res?.ok ? await res.json().catch(() => null) : null;
    if (!Array.isArray(lista)) return null;
    setNovidades(lista);
    return lista;
  }, []);
  useEffect(() => { void carregarNovidades(); }, [carregarNovidades]);
  const mapaNovidades = useMemo(() => new Map(novidades.map((n) => [n.demandaId, n])), [novidades]);

  /*
   * Ao voltar para a aba, confere se chegou demanda nova (resposta de poucos
   * bytes). Se chegou, atualiza a lista — que também só traz o que mudou.
   */
  useEffect(() => {
    const aoVoltar = async () => {
      if (document.visibilityState !== 'visible') return;
      const antes = new Set(novidades.map((n) => n.demandaId));
      const agora = await carregarNovidades();
      if (agora?.some((n) => !antes.has(n.demandaId))) void carregar();
    };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => document.removeEventListener('visibilitychange', aoVoltar);
  }, [novidades, carregarNovidades, carregar]);

  /* Radar VPN: pedidos e alertas esperando o André (selo na barra lateral). */
  const [pendenciasVpn, setPendenciasVpn] = useState(0);
  const carregarResumoVpn = useCallback(async () => {
    if (!sessao.vpn) return;
    const r = await fetch('/api/vpn/resumo', { cache: 'no-store' }).catch(() => null);
    const d = r?.ok ? await r.json().catch(() => null) : null;
    if (d) setPendenciasVpn((d.pedidos ?? 0) + (d.alertas ?? 0));
  }, [sessao.vpn]);
  useEffect(() => {
    if (!sessao.vpn) return;
    void carregarResumoVpn();
    const ao = () => { if (document.visibilityState === 'visible') void carregarResumoVpn(); };
    document.addEventListener('visibilitychange', ao);
    // Pedido de mais tempo perto das 18:10 não pode esperar: confere a cada 2 min com a aba à vista.
    const t = setInterval(ao, 120_000);
    return () => { document.removeEventListener('visibilitychange', ao); clearInterval(t); };
  }, [sessao.vpn, carregarResumoVpn]);

  /* Aviso na hora (pelo canal do chat): toast, lista e selos atualizados. */
  useEffect(() => {
    const ao = (e: Event) => {
      const a = (e as CustomEvent<AvisoDemandaNova>).detail;
      if (!a) return;
      notificar(`🆕 ${fraseDaNovidade(a.motivo, a.por).replace('esta demanda', 'uma demanda')}: "${a.titulo}"`, 'info');
      void carregar();
      void carregarNovidades();
    };
    window.addEventListener(EVENTO_NAVEGADOR_DEMANDA_NOVA, ao);
    return () => window.removeEventListener(EVENTO_NAVEGADOR_DEMANDA_NOVA, ao);
  }, [notificar, carregar, carregarNovidades]);

  /* Abriu a demanda: ela deixa de ser novidade (aqui na hora; no servidor em seguida). */
  const idAberto = detalhe?.id ?? null;
  useEffect(() => {
    if (!idAberto || !mapaNovidades.has(idAberto)) return;
    setNovidades((lista) => lista.filter((n) => n.demandaId !== idAberto));
    // Entrando na conta de outra pessoa por link de acesso, não "lê" por ela.
    if (!sessao.personificadoPor) void fetch(`/api/demandas/${idAberto}/vista`, { method: 'POST' }).catch(() => {});
  }, [idAberto, mapaNovidades, sessao.personificadoPor]);

  // Link do e-mail: ?demanda=<id> abre a demanda direto, sem precisar navegar.
  const linkDemanda = searchParams.get('demanda');
  const [linkAberto, setLinkAberto] = useState(false);
  useEffect(() => {
    if (!linkDemanda || linkAberto || demandas.length === 0) return;
    const alvo = demandas.find((d) => d.id === linkDemanda);
    if (alvo) {
      setAba('demandas');
      setDetalhe(alvo);
    }
    setLinkAberto(true);
  }, [linkDemanda, linkAberto, demandas]);

  /** Datas futuras das recorrências, no mesmo recorte de pessoa da lista. */
  const previstas = useMemo(() => {
    const doFiltro = sessao.perfil === 'ADMIN' && autorFiltro !== 'TODOS'
      ? regras.filter((r) => r.autorId === autorFiltro)
      : regras;
    return calcularPrevistas(doFiltro, hoje);
  }, [regras, autorFiltro, sessao.perfil, hoje]);

  const atrasadas = useMemo(
    () =>
      demandas.filter((d) => situacaoDe(d.status, d.prazo.slice(0, 10), hoje) === 'ATRASADA').length,
    [demandas, hoje],
  );

  function abrirNova(prazo: string) {
    setNovaEm(prazo);
  }

  /** A lista de regras já vem recortada por permissão: se está nela, dá para editar. */
  const podeEditarRegra = useCallback(
    (id: string) => regras.some((r) => r.id === id),
    [regras],
  );
  const regraEmEdicao = regraEditada ? regras.find((r) => r.id === regraEditada) : undefined;

  /**
   * Move uma demanda de coluna no quadro. A tela muda na hora e só depois
   * confirmamos no servidor — se falhar, voltamos ao estado anterior.
   */
  const moverDemanda = useCallback(
    async (demanda: Demanda, status: string) => {
      if (demanda.status === status) return;
      const anterior = demandas;
      setDemandas((lista) =>
        lista.map((d) => (d.id === demanda.id ? { ...d, status } : d)),
      );
      try {
        const r = await fetch(`/api/demandas/${demanda.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        });
        if (!r.ok) {
          const corpo = await r.json().catch(() => null);
          throw new Error(corpo?.erro ?? 'Não foi possível mover a demanda.');
        }
        await carregar();
        notificar(`"${demanda.titulo}" foi movida.`, 'ok');
      } catch (e) {
        setDemandas(anterior);
        notificar(e instanceof Error ? e.message : 'Não foi possível mover a demanda.', 'erro');
      }
    },
    [demandas, carregar, notificar],
  );

  return (
    <ProvedorDialogo>
    <ProvedorEdicaoGoogle ativo={Boolean(sessao.documentos)} notificar={notificar}>
    <ProvedorChat ativo={Boolean(sessao.chat)} meuId={sessao.id} podeApagarConversas={sessao.perfil === 'ADMIN'} notificar={notificar}>
    <Casca
      sessao={sessao}
      aba={aba}
      aoTrocarAba={setAba}
      atrasadas={atrasadas}
      novas={novidades.length}
      pendenciasVpn={pendenciasVpn}
      aoNovaDemanda={() => abrirNova(hoje)}
    >
    <ProvedorNovidades value={mapaNovidades}>
      {carregando ? (
        <div className="cartao">
          <div className="vazio"><span className="girando">⏳</span> Carregando…</div>
        </div>
      ) : aba === 'painel' && sessao.perfil === 'ADMIN' ? (
        <TelaPainel
          sessao={sessao}
          demandas={demandas}
          equipe={equipe}
          hoje={hoje}
          aoAbrirDemanda={setDetalhe}
          aoVerDemandas={() => setAba('demandas')}
          aoVerEquipe={() => setAba('equipe')}
        />
      ) : aba === 'calendario' ? (
        <TelaCalendario
          sessao={sessao}
          demandas={demandas}
          previstas={previstas}
          hoje={hoje}
          ano={ano}
          mes={mes}
          diaSelecionado={diaSelecionado}
          aoMudarMes={(a, m) => { setAno(a); setMes(m); }}
          aoSelecionarDia={(dia) => { setDiaSelecionado(dia); setDiaAberto(dia); }}
          aoAbrirDemanda={setDetalhe}
          aoNovaDemanda={abrirNova}
          aoEditarRecorrencia={setRegraEditada}
          podeEditarRecorrencia={podeEditarRegra}
          aoVerDemandas={() => setAba('demandas')}
          ofensiva={ofensiva}
          aoAbrirOfensiva={() => setOfensivaAberta(true)}
          ofensivaPulsando={seloPulsando}
        />
      ) : aba === 'demandas' ? (
        <TelaDemandas
          sessao={sessao}
          demandas={demandas}
          equipe={equipe}
          hoje={hoje}
          autorFiltro={autorFiltro}
          aoMudarAutor={setAutorFiltro}
          aoAbrirDemanda={setDetalhe}
          aoNovaDemanda={abrirNova}
          aoMoverDemanda={moverDemanda}
        />
      ) : aba === 'arquivos' && sessao.documentos ? (
        <TelaArquivos notificar={notificar} sessaoId={sessao.id} />
      ) : aba === 'alertas' && sessao.perfil === 'ADMIN' ? (
        <TelaAlertas sessao={sessao} notificar={notificar} aoDisparar={carregar} />
      ) : aba === 'vpn' && sessao.vpn ? (
        <TelaVpn notificar={notificar} aoMudarResumo={() => void carregarResumoVpn()} />
      ) : aba === 'perfil' ? (
        <TelaPerfil sessao={sessao} aoAtualizar={carregar} notificar={notificar} />
      ) : aba === 'equipe' && sessao.perfil === 'ADMIN' ? (
        <TelaEquipe sessao={sessao} equipe={equipe} aoAtualizar={carregar} notificar={notificar} />
      ) : (
        /*
         * Aba restrita alcançada por um analista (estado antigo, link direto).
         * Cai no calendário em vez de mostrar tela alheia — antes o fallback
         * era a própria TelaEquipe, que vazaria a lista do time.
         */
        <TelaCalendario
          sessao={sessao}
          demandas={demandas}
          previstas={previstas}
          hoje={hoje}
          ano={ano}
          mes={mes}
          diaSelecionado={diaSelecionado}
          aoMudarMes={(a, m) => { setAno(a); setMes(m); }}
          aoSelecionarDia={(dia) => { setDiaSelecionado(dia); setDiaAberto(dia); }}
          aoAbrirDemanda={setDetalhe}
          aoNovaDemanda={abrirNova}
          aoEditarRecorrencia={setRegraEditada}
          podeEditarRecorrencia={podeEditarRegra}
          aoVerDemandas={() => setAba('demandas')}
          ofensiva={ofensiva}
          aoAbrirOfensiva={() => setOfensivaAberta(true)}
          ofensivaPulsando={seloPulsando}
        />
      )}

      {diaAberto && (
        <ModalDia
          dia={diaAberto}
          demandas={demandas}
          previstas={previstas}
          hoje={hoje}
          sessao={sessao}
          aoFechar={() => setDiaAberto(null)}
          aoAbrirDemanda={setDetalhe}
          aoNovaDemanda={abrirNova}
          aoEditarRecorrencia={setRegraEditada}
          podeEditarRecorrencia={podeEditarRegra}
        />
      )}

      {detalhe && (
        <GavetaDemanda
          demanda={detalhe}
          hoje={hoje}
          sessao={sessao}
          podeEditar={podeEditarDemanda(detalhe, sessao)}
          equipe={equipe}
          aoFechar={() => setDetalhe(null)}
          aoAtualizar={carregar}
          aoEditarRecorrencia={
            detalhe.recorrencia && podeEditarRegra(detalhe.recorrencia.id) ? setRegraEditada : undefined
          }
          notificar={notificar}
        />
      )}

      {novaEm && (
        <ModalNovaDemanda
          prazoInicial={novaEm}
          sessao={sessao}
          equipe={equipe}
          aoFechar={() => setNovaEm(null)}
          aoCriar={carregar}
          notificar={notificar}
        />
      )}

      {regraEmEdicao && (
        <ModalNovaDemanda
          prazoInicial={regraEmEdicao.inicio.slice(0, 10)}
          sessao={sessao}
          equipe={equipe}
          recorrencia={regraEmEdicao}
          aoFechar={() => setRegraEditada(null)}
          aoCriar={carregar}
          notificar={notificar}
        />
      )}

      {sessao.perfil !== 'ADMIN' && ofensivaAberta && ofensiva && (
        <GavetaOfensiva ofensiva={ofensiva} aoFechar={() => setOfensivaAberta(false)} />
      )}

      {sessao.perfil !== 'ADMIN' && brinde !== null && (
        <ModalOfensiva
          dias={brinde}
          meta={metaAtual(brinde)}
          aoFechar={() => setBrinde(null)}
        />
      )}

      <BandejaChat notificar={notificar} />

      <div className="toast-area">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tipo}`}>{t.texto}</div>
        ))}
      </div>
    </ProvedorNovidades>
    </Casca>
    </ProvedorChat>
    </ProvedorEdicaoGoogle>
    </ProvedorDialogo>
  );
}
