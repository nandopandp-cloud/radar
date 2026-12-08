'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { LogoDrive } from '@/components/LogoDrive';
import { IconeAbrirFora, IconeX } from '@/components/icones';
import type { DocumentoUI } from '@/lib/documentos';
import {
  formatoGoogle, TAMANHO_MAXIMO_GOOGLE, urlDoEditorGoogle, type EdicaoGoogleUI,
} from '@/lib/edicao-google';
import {
  apagarNoGoogle, criarNoGoogle, entrarNoGoogle, exportarDoGoogle, googleConfigurado,
  modificadoNoGoogle, prepararGoogle, tokenAtual,
} from '@/lib/google-drive';
import type { Notificar } from '@/lib/tipos';

/** De quanto em quanto tempo o Radar confere se a cópia mudou no Google. */
const INTERVALO_MS = 60_000;

/** Guarda, por aba, quais edições estavam abertas quando a pessoa fechou a caixa. */
const CHAVE_FECHADA = 'radar:edicao-google-fechada';

/** Evento que a tela de documentos escuta para recarregar a lista. */
export const EVENTO_DOCUMENTOS_MUDARAM = 'radar:documentos-mudaram';

type Contexto = {
  ativo: boolean;
  edicoes: EdicaoGoogleUI[];
  editar: (d: DocumentoUI) => Promise<void>;
  concluir: (documentoId: string) => Promise<void>;
};

const Ctx = createContext<Contexto>({
  ativo: false, edicoes: [], editar: async () => {}, concluir: async () => {},
});

export function useEdicaoGoogle(): Contexto {
  return useContext(Ctx);
}

/**
 * Edição de Word/Excel/PowerPoint no Google, sem botão de salvar.
 *
 * "Editar no Google" cria uma cópia convertida no Drive da pessoa e abre o
 * editor do Google. Enquanto o Radar estiver aberto (em qualquer tela, em
 * qualquer aba), este provedor confere a cópia a cada minuto e sempre que a
 * pessoa volta para o Radar; se ela mudou, exporta no formato original e
 * grava no mesmo documento. "Concluir" faz a última sincronização e apaga a
 * cópia do Google. Se o Radar for fechado no meio, a sincronização retoma na
 * próxima vez que ele abrir.
 */
export function ProvedorEdicaoGoogle({
  ativo,
  notificar,
  children,
}: {
  /** Só para quem tem acesso à área de documentos e com o Google configurado. */
  ativo: boolean;
  notificar: Notificar;
  children: React.ReactNode;
}) {
  const habilitado = ativo && googleConfigurado;
  const [edicoes, setEdicoes] = useState<EdicaoGoogleUI[]>([]);
  const [precisaEntrar, setPrecisaEntrar] = useState(false);
  const [preparando, setPreparando] = useState<string | null>(null);
  /** Edição pronta cuja aba do Google não pôde ser aberta sozinha (bloqueio de pop-up). */
  const [pronta, setPronta] = useState<{ nome: string; url: string } | null>(null);
  /**
   * A caixa fechada vale para o conjunto de edições daquele momento: a
   * sincronização segue por trás, e a caixa volta sozinha se outra edição
   * começar. Para concluir depois, o arquivo tem "Concluir edição" no painel.
   */
  const [fechadaPara, setFechadaPara] = useState<string | null>(null);
  useEffect(() => {
    try { setFechadaPara(sessionStorage.getItem(CHAVE_FECHADA)); } catch { /* sem armazenamento */ }
  }, []);
  const ocupado = useRef(false);
  const avisar = useRef(notificar);
  avisar.current = notificar;

  const carregar = useCallback(async () => {
    if (!habilitado) return [];
    const res = await fetch('/api/documentos/edicoes-google').catch(() => null);
    const dados = res?.ok ? await res.json().catch(() => []) : [];
    const lista: EdicaoGoogleUI[] = Array.isArray(dados) ? dados : [];
    setEdicoes(lista);
    return lista;
  }, [habilitado]);

  /** Sobe ao R2 o que veio do Google e grava no documento. */
  const trazer = useCallback(async (e: EdicaoGoogleUI, acesso: string, modificadoEm: string) => {
    const formato = formatoGoogle(e.nome);
    if (!formato) return;
    const blob = await exportarDoGoogle(acesso, e.googleId, formato.exportar);
    const res = await fetch('/api/documentos/envio', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ arquivos: [{ nome: e.nome, tamanho: blob.size }] }),
    });
    const links = await res.json().catch(() => null);
    if (!res.ok || !Array.isArray(links)) throw new Error(links?.erro ?? 'envio recusado');
    const put = await fetch(links[0].url, { method: 'PUT', body: blob });
    if (!put.ok) throw new Error('o arquivo não subiu');
    const sinc = await fetch(`/api/documentos/${e.documentoId}/google/sincronizar`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chave: links[0].chave, googleModificadoEm: modificadoEm }),
    });
    const dados = await sinc.json().catch(() => null);
    if (!sinc.ok) throw new Error(dados?.erro ?? 'não foi registrado');
    window.dispatchEvent(new Event(EVENTO_DOCUMENTOS_MUDARAM));
  }, []);

  /** Confere todas as edições abertas e traz o que mudou. Não abre janela de login. */
  const sincronizar = useCallback(async (silencioso = true) => {
    if (!habilitado || ocupado.current) return;
    ocupado.current = true;
    try {
      const lista = await carregar();
      if (lista.length === 0) { setPrecisaEntrar(false); return; }
      const acesso = tokenAtual();
      if (!acesso) { setPrecisaEntrar(true); return; }
      setPrecisaEntrar(false);
      for (const e of lista) {
        try {
          const modificadoEm = await modificadoNoGoogle(acesso, e.googleId);
          if (modificadoEm === null) {
            // A cópia foi apagada no Google: não há mais o que trazer.
            await fetch(`/api/documentos/${e.documentoId}/google`, { method: 'DELETE' });
            avisar.current(`A cópia de "${e.nome}" não existe mais no Google; a edição foi encerrada.`, 'info');
            continue;
          }
          if (e.googleModificadoEm && new Date(modificadoEm) <= new Date(e.googleModificadoEm)) continue;
          await trazer(e, acesso, modificadoEm);
          if (!silencioso) avisar.current(`"${e.nome}" salvo no Radar.`, 'ok');
        } catch (erro) {
          avisar.current(
            `Não foi possível trazer "${e.nome}" do Google: ${erro instanceof Error ? erro.message : 'erro'}.`,
            'erro',
          );
        }
      }
      await carregar();
    } finally {
      ocupado.current = false;
    }
  }, [habilitado, carregar, trazer]);

  /* Confere ao abrir, a cada minuto e sempre que a pessoa volta para o Radar. */
  useEffect(() => {
    if (!habilitado) return;
    prepararGoogle();
    void sincronizar();
    // Aba escondida não confere: ao voltar, o visibilitychange já confere na hora.
    const t = setInterval(() => { if (document.visibilityState === 'visible') void sincronizar(); }, INTERVALO_MS);
    const aoVoltar = () => { if (document.visibilityState === 'visible') void sincronizar(); };
    document.addEventListener('visibilitychange', aoVoltar);
    window.addEventListener('focus', aoVoltar);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', aoVoltar);
      window.removeEventListener('focus', aoVoltar);
    };
  }, [habilitado, sincronizar]);

  const editar = useCallback(async (d: DocumentoUI) => {
    const formato = formatoGoogle(d.nome);
    if (!habilitado || !formato) return;
    const existente = edicoes.find((e) => e.documentoId === d.id);
    if (existente) {
      window.open(urlDoEditorGoogle(d.nome, existente.googleId), '_blank');
      return;
    }
    if (d.tamanho > TAMANHO_MAXIMO_GOOGLE) {
      avisar.current('Arquivos acima de 10 MB não podem ser editados no Google. Baixe para editar.', 'info');
      return;
    }
    // Com o Google já conectado, a aba abre agora (ainda dentro do clique,
    // para o navegador não bloquear) e recebe o endereço quando a cópia ficar pronta.
    const jaConectado = tokenAtual();
    const aba = jaConectado ? window.open('', '_blank') : null;
    aba?.document.write('<p style="font-family:sans-serif;padding:24px">Abrindo no Google…</p>');
    setPreparando(d.nome);
    try {
      const acesso = jaConectado ?? await entrarNoGoogle();
      const original = await fetch(`/api/documentos/${d.id}?baixar=1`);
      if (!original.ok) throw new Error('não foi possível ler o arquivo do Radar');
      const blob = await original.blob();
      const copia = await criarNoGoogle(acesso, blob, d.nome, formato.google);
      const res = await fetch(`/api/documentos/${d.id}/google`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ googleId: copia.id, googleModificadoEm: copia.modificadoEm }),
      });
      if (!res.ok) {
        const dados = await res.json().catch(() => null);
        await apagarNoGoogle(acesso, copia.id).catch(() => {});
        throw new Error(dados?.erro ?? 'não foi possível registrar a edição');
      }
      const url = urlDoEditorGoogle(d.nome, copia.id);
      if (aba) aba.location.href = url;
      else setPronta({ nome: d.nome, url });
      await carregar();
    } catch (e) {
      aba?.close();
      avisar.current(`Não foi possível abrir no Google: ${e instanceof Error ? e.message : 'erro'}.`, 'erro');
    } finally {
      setPreparando(null);
    }
  }, [habilitado, edicoes, carregar]);

  const concluir = useCallback(async (documentoId: string) => {
    const e = edicoes.find((x) => x.documentoId === documentoId);
    if (!e) return;
    try {
      const acesso = tokenAtual() ?? await entrarNoGoogle();
      // Última conferência antes de apagar a cópia: nada editado fica para trás.
      const modificadoEm = await modificadoNoGoogle(acesso, e.googleId);
      if (modificadoEm && (!e.googleModificadoEm || new Date(modificadoEm) > new Date(e.googleModificadoEm))) {
        await trazer(e, acesso, modificadoEm);
      }
      await apagarNoGoogle(acesso, e.googleId);
      await fetch(`/api/documentos/${e.documentoId}/google`, { method: 'DELETE' });
      avisar.current(`Edição de "${e.nome}" concluída e salva no Radar.`, 'ok');
      await carregar();
    } catch (erro) {
      avisar.current(
        `Não foi possível concluir "${e.nome}": ${erro instanceof Error ? erro.message : 'erro'}. A edição continua aberta.`,
        'erro',
      );
    }
  }, [edicoes, trazer, carregar]);

  async function reconectar() {
    try {
      await entrarNoGoogle();
      setPrecisaEntrar(false);
      await sincronizar(false);
    } catch (e) {
      avisar.current(e instanceof Error ? e.message : 'Não foi possível entrar no Google.', 'erro');
    }
  }

  const ultima = edicoes
    .map((e) => e.sincronizadoEm)
    .filter((x): x is string => Boolean(x))
    .sort()
    .at(-1);

  const assinatura = edicoes.map((e) => e.id).sort().join(',');
  const fechada = !preparando && !pronta && fechadaPara === assinatura;

  function fecharCaixa() {
    setPronta(null);
    setFechadaPara(assinatura);
    try { sessionStorage.setItem(CHAVE_FECHADA, assinatura); } catch { /* vale só até recarregar */ }
  }

  return (
    <Ctx.Provider value={{ ativo: habilitado, edicoes, editar, concluir }}>
      {children}
      {habilitado && (edicoes.length > 0 || preparando || pronta) && !fechada && (
        <div className="eg-barra" role="status">
          <div className="eg-topo">
            <LogoDrive size={16} />
            <strong>
              {preparando
                ? `Abrindo "${preparando}" no Google…`
                : `Editando no Google: ${edicoes.length} ${edicoes.length === 1 ? 'arquivo' : 'arquivos'}`}
            </strong>
            {!preparando && (
              <button
                className="btn-icone eg-fechar"
                onClick={fecharCaixa}
                aria-label="Fechar"
                title="Fechar (a edição continua; para concluir, use o painel do arquivo em Documentos)"
              >
                <IconeX size={16} />
              </button>
            )}
          </div>
          {pronta && (
            <div className="eg-linha eg-pronta">
              <span className="eg-nome">“{pronta.nome}” está pronto.</span>
              <a className="btn btn-primario btn-pequeno" href={pronta.url} target="_blank" rel="noopener" onClick={() => setPronta(null)}>
                <IconeAbrirFora size={14} /> Abrir no Google
              </a>
            </div>
          )}
          {precisaEntrar && (
            <div className="eg-linha eg-alerta">
              <span className="eg-nome">O acesso ao Google expirou — reconecte para continuar salvando no Radar.</span>
              <button className="btn btn-primario btn-pequeno" onClick={() => void reconectar()}>Reconectar</button>
            </div>
          )}
          {edicoes.map((e) => (
            <div key={e.id} className="eg-linha">
              <span className="eg-nome" title={e.nome}>{e.nome}</span>
              <a className="btn btn-plano btn-pequeno" href={urlDoEditorGoogle(e.nome, e.googleId)} target="_blank" rel="noopener">
                Abrir
              </a>
              <button className="btn btn-secundario btn-pequeno" onClick={() => void concluir(e.documentoId)}>
                Concluir
              </button>
            </div>
          ))}
          {edicoes.length > 0 && (
            <div className="eg-rodape">
              Salva no Radar sozinho a cada minuto
              {ultima ? ` · última vez às ${new Date(ultima).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}
            </div>
          )}
        </div>
      )}
    </Ctx.Provider>
  );
}
