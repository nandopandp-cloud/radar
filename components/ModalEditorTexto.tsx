'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArquivoIcone } from '@/components/ArquivoIcone';
import { useDialogo } from '@/components/Dialogo';
import { IconeBaixar, IconeX } from '@/components/icones';
import { tipoVisual, type DocumentoUI } from '@/lib/documentos';
import type { Codificacao } from '@/lib/texto';
import type { Notificar } from '@/lib/tipos';

type Aberto = {
  texto: string;
  codificacao: Codificacao;
  crlf: boolean;
  versao: string;
  podeEditar: boolean;
};

const ROTULO_CODIFICACAO: Record<Codificacao, string> = {
  'utf-8': 'UTF-8',
  'utf-8-bom': 'UTF-8 com BOM',
  'windows-1252': 'ANSI (Windows)',
};

/**
 * Editor de arquivos de texto dentro do Radar: abre, edita e salva no mesmo
 * lugar, com o mesmo nome — sem baixar e subir de novo. Mantém a codificação
 * e as quebras de linha do arquivo original. Quem só pode ver abre em leitura.
 */
export function ModalEditorTexto({
  documento,
  notificar,
  aoFechar,
  aoSalvar,
}: {
  documento: DocumentoUI;
  notificar: Notificar;
  aoFechar: () => void;
  /** Avisa a tela para atualizar tamanho e data na lista. */
  aoSalvar: (d: { tamanho: number; modificadoEm: string }) => void;
}) {
  const { confirmar } = useDialogo();
  const [aberto, setAberto] = useState<Aberto | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [texto, setTexto] = useState('');
  const [salvando, setSalvando] = useState(false);
  const campo = useRef<HTMLTextAreaElement>(null);
  /** A pergunta "sair sem salvar?" está aberta: o Esc é dela, não do editor. */
  const perguntando = useRef(false);
  const alterado = aberto !== null && texto !== aberto.texto;

  useEffect(() => {
    let vivo = true;
    (async () => {
      const res = await fetch(`/api/documentos/${documento.id}/texto`);
      const dados = await res.json().catch(() => null);
      if (!vivo) return;
      if (!res.ok || !dados) { setErro(dados?.erro ?? 'Não foi possível abrir o arquivo.'); return; }
      setAberto(dados);
      setTexto(dados.texto);
      setTimeout(() => campo.current?.focus(), 0);
    })();
    return () => { vivo = false; };
  }, [documento.id]);

  const salvar = useCallback(async () => {
    if (!aberto || !aberto.podeEditar || !alterado || salvando) return;
    setSalvando(true);
    const res = await fetch(`/api/documentos/${documento.id}/texto`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ texto, codificacao: aberto.codificacao, crlf: aberto.crlf, versao: aberto.versao }),
    });
    const dados = await res.json().catch(() => null);
    setSalvando(false);
    if (!res.ok) {
      notificar(dados?.erro ?? 'Não foi possível salvar.', 'erro');
      return;
    }
    setAberto({ ...aberto, texto, versao: dados.versao });
    aoSalvar({ tamanho: dados.tamanho, modificadoEm: dados.versao });
    notificar(
      dados.perdidos > 0
        ? `Salvo. ${dados.perdidos} caractere(s) não existem na codificação do arquivo (ANSI) e viraram "?".`
        : 'Salvo.',
      dados.perdidos > 0 ? 'info' : 'ok',
    );
  }, [aberto, alterado, salvando, texto, documento.id, notificar, aoSalvar]);

  const fechar = useCallback(async () => {
    if (perguntando.current) return;
    if (alterado) {
      perguntando.current = true;
      const sair = await confirmar({
        titulo: 'Sair sem salvar?',
        mensagem: 'As alterações feitas neste arquivo serão perdidas.',
        confirmar: 'Sair sem salvar',
        cancelar: 'Continuar editando',
        tom: 'aviso',
      });
      perguntando.current = false;
      if (!sair) { campo.current?.focus(); return; }
    }
    aoFechar();
  }, [alterado, confirmar, aoFechar]);

  /* Ctrl/Cmd+S salva; Esc fecha (perguntando, se houver alterações). */
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void salvar(); }
      if (e.key === 'Escape' && !perguntando.current) { e.preventDefault(); void fechar(); }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [salvar, fechar]);

  /* Fechar a aba do navegador com alterações pendentes também pergunta. */
  useEffect(() => {
    if (!alterado) return;
    const antes = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', antes);
    return () => window.removeEventListener('beforeunload', antes);
  }, [alterado]);

  const linhas = texto ? texto.split('\n').length : 0;

  return (
    <>
      <div className="veu" onClick={() => void fechar()} />
      <div className="editor-modal" role="dialog" aria-modal="true" aria-label={`Editar ${documento.nome}`}>
        <div className="editor-topo">
          <ArquivoIcone tipo={tipoVisual(documento.nome, documento.tipo)} size={18} />
          <div className="editor-nome">
            <div className="editor-titulo" title={documento.nome}>{documento.nome}</div>
            <div className="editor-sub">
              {!aberto
                ? 'Abrindo…'
                : !aberto.podeEditar
                  ? 'Só leitura — você não tem permissão para editar este arquivo'
                  : salvando ? 'Salvando…' : alterado ? 'Alterações não salvas' : 'Tudo salvo'}
            </div>
          </div>
          <a
            className="btn btn-secundario btn-pequeno"
            href={`/api/documentos/${documento.id}?baixar=1`}
            title="Baixar a versão salva"
          >
            <IconeBaixar size={15} /> Baixar
          </a>
          {aberto?.podeEditar && (
            <button className="btn btn-primario btn-pequeno" onClick={() => void salvar()} disabled={!alterado || salvando}>
              Salvar
            </button>
          )}
          <button className="btn-icone" onClick={() => void fechar()} aria-label="Fechar o editor">
            <IconeX size={18} />
          </button>
        </div>

        {erro ? (
          <div className="vazio"><p className="vazio-texto">{erro}</p></div>
        ) : (
          <textarea
            ref={campo}
            className="editor-campo"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            readOnly={!aberto?.podeEditar}
            spellCheck={false}
            wrap="off"
            aria-label={`Conteúdo de ${documento.nome}`}
            placeholder={aberto ? '' : 'Abrindo…'}
          />
        )}

        <div className="editor-rodape">
          <span>{linhas} {linhas === 1 ? 'linha' : 'linhas'}</span>
          {aberto && <span>{ROTULO_CODIFICACAO[aberto.codificacao]} · {aberto.crlf ? 'Windows (CRLF)' : 'LF'}</span>}
          {aberto?.podeEditar && <span>Ctrl+S salva</span>}
        </div>
      </div>
    </>
  );
}
