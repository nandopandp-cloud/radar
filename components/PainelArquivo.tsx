'use client';

import { useEffect, useState } from 'react';
import { ArquivoIcone } from '@/components/ArquivoIcone';
import { Avatar } from '@/components/Avatar';
import { useEdicaoGoogle } from '@/components/EdicaoGoogle';
import { LogoDrive } from '@/components/LogoDrive';
import { formatoGoogle, urlDoEditorGoogle } from '@/lib/edicao-google';
import {
  IconeAbrirFora, IconeBaixar, IconeCopiar, IconeEquipe, IconeLapis, IconeLixeira, IconeMais,
  IconeMover, IconePasta, IconeX,
} from '@/components/icones';
import {
  CORES_PASTA, dataDocumento, EMOJIS_PASTA, tamanhoDocumento, tipoVisual, validarEmoji,
  type DocumentoUI, type PastaUI,
} from '@/lib/documentos';

export type Selecao =
  | { tipo: 'pasta'; pasta: PastaUI }
  | { tipo: 'documento'; documento: DocumentoUI };

const ROTULO_TIPO: Record<string, string> = {
  planilha: 'Planilha',
  documento: 'Documento',
  apresentacao: 'Apresentação',
  pdf: 'PDF',
  imagem: 'Imagem',
  outro: 'Arquivo',
};

/**
 * O que a pessoa pode fazer com o item selecionado. Gestores podem tudo;
 * colaboradores, só dentro das pastas liberadas com "editar" — e a pasta
 * liberada em si não pode ser alterada.
 */
export type Permite = {
  /** Renomear, mover, duplicar, excluir (e, em pasta, cor e emoji). */
  alterar: boolean;
  /** Criar subpasta dentro (só pasta). */
  criarDentro: boolean;
  /** Compartilhar e ver quem acessa: só gestores. */
  gerir: boolean;
};

/** Ações de edição. Ausentes = só leitura. */
export type AcoesDeEdicao = {
  aoNovaSubpasta: (paiId: string) => void;
  aoRenomearPasta: (p: PastaUI) => void;
  aoExcluirPasta: (p: PastaUI) => void;
  aoDuplicarPasta: (p: PastaUI) => void;
  aoPersonalizar: (p: PastaUI, mudanca: { cor?: string | null; emoji?: string | null }) => void;
  aoRenomearDocumento: (d: DocumentoUI) => void;
  aoExcluirDocumento: (d: DocumentoUI) => void;
  aoDuplicarDocumento: (d: DocumentoUI) => void;
  aoCompartilhar: (s: Selecao) => void;
  aoMover: (s: Selecao) => void;
};

/** Detalhes e ações do que está selecionado na área de documentos. */
export function PainelArquivo({
  selecao,
  caminho,
  totais,
  aoFechar,
  aoAbrirPasta,
  edicao: acoes,
  permite,
  aoAbrirNoEditor,
}: {
  selecao: Selecao;
  /** Pastas acima do item, da raiz visível até a que o contém. */
  caminho: PastaUI[];
  totais: { subpastas: number; arquivos: number } | null;
  aoFechar: () => void;
  aoAbrirPasta: (id: string) => void;
  edicao: AcoesDeEdicao | null;
  permite: Permite;
  /** Arquivos de texto: abre no editor do Radar. Nulo para os demais. */
  aoAbrirNoEditor: ((d: DocumentoUI) => void) | null;
}) {
  // Sem nenhuma permissão, o painel é só de leitura.
  const edicao = acoes && (permite.alterar || permite.criarDentro || permite.gerir) ? acoes : null;
  const google = useEdicaoGoogle();
  const formato = selecao.tipo === 'documento' ? formatoGoogle(selecao.documento.nome) : null;
  const noGoogle = selecao.tipo === 'documento'
    ? google.edicoes.find((e) => e.documentoId === selecao.documento.id) ?? null
    : null;
  const podeGoogle = google.ativo && formato !== null && permite.alterar;
  const ehPasta = selecao.tipo === 'pasta';
  const nome = ehPasta ? selecao.pasta.nome : selecao.documento.nome;
  const tipo = ehPasta ? 'pasta' : tipoVisual(selecao.documento.nome, selecao.documento.tipo);
  const compartilhadoCom = ehPasta ? selecao.pasta.compartilhadaCom : selecao.documento.compartilhadoCom;

  const localizacao = (
    <dd>
      Documentos
      {caminho.map((p) => (
        <span key={p.id}>
          {' › '}
          <button className="arq-link-pasta" onClick={() => aoAbrirPasta(p.id)}>{p.nome}</button>
        </span>
      ))}
    </dd>
  );

  return (
    <aside className="arq-painel">
      <div className="arq-painel-topo">
        <ArquivoIcone
          tipo={tipo}
          size={ehPasta ? 22 : 20}
          corPasta={ehPasta ? selecao.pasta.cor : null}
          emoji={ehPasta ? selecao.pasta.emoji : null}
        />
        <div className="arq-painel-nome">
          <div className="arq-painel-titulo" title={nome}>{nome}</div>
          <div className="arq-painel-sub">
            {ehPasta
              ? 'Pasta'
              : `${ROTULO_TIPO[tipo] ?? 'Arquivo'} · ${tamanhoDocumento(selecao.documento.tamanho)}`}
          </div>
        </div>
        <button className="btn-icone" onClick={aoFechar} aria-label="Fechar detalhes">
          <IconeX size={18} />
        </button>
      </div>

      <div className="arq-painel-corpo">
        {selecao.tipo === 'pasta' ? (
          <dl className="arq-dados">
            <dt>Localização</dt>
            {localizacao}
            <dt>Conteúdo</dt>
            <dd>
              {totais?.subpastas ?? 0} {totais?.subpastas === 1 ? 'subpasta' : 'subpastas'} ·{' '}
              {totais?.arquivos ?? 0} {totais?.arquivos === 1 ? 'arquivo' : 'arquivos'}
            </dd>
            {selecao.pasta.criadoPorNome && (
              <>
                <dt>Criada por</dt>
                <dd>{selecao.pasta.criadoPorNome}</dd>
              </>
            )}
            <dt>Criada em</dt>
            <dd>{dataDocumento(selecao.pasta.criadoEm)}</dd>
          </dl>
        ) : (
          <dl className="arq-dados">
            <dt>Localização</dt>
            {localizacao}
            <dt>Enviado por</dt>
            <dd>
              {selecao.documento.autorNome}
              {selecao.documento.origem === 'drive' && ' (migrado do Google Drive)'}
            </dd>
            <dt>Última modificação</dt>
            <dd>{dataDocumento(selecao.documento.modificadoEm)}</dd>
            <dt>No Radar desde</dt>
            <dd>{dataDocumento(selecao.documento.criadoEm)}</dd>
          </dl>
        )}

        {permite.gerir && compartilhadoCom > 0 && (
          <p className="arq-compartilhado-aviso">
            <IconeEquipe size={15} /> Compartilhado com {compartilhadoCom}{' '}
            {compartilhadoCom === 1 ? 'pessoa' : 'pessoas'}
          </p>
        )}

        {permite.gerir && selecao.tipo === 'pasta' && <QuemAcessa pastaId={selecao.pasta.id} />}

        {edicao && permite.alterar && selecao.tipo === 'pasta' && (
          <Aparencia
            key={selecao.pasta.id}
            pasta={selecao.pasta}
            aoMudar={(m) => edicao.aoPersonalizar(selecao.pasta, m)}
          />
        )}
      </div>

      <div className="arq-painel-acoes">
        {selecao.tipo === 'pasta' ? (
          <>
            <button
              className="btn btn-primario btn-bloco"
              onClick={() => aoAbrirPasta(selecao.pasta.id)}
            >
              <IconePasta size={16} /> Abrir pasta
            </button>
            {edicao && (
              <div className="arq-acoes-grade">
                {permite.criarDentro && (
                  <button
                    className="btn btn-secundario btn-pequeno"
                    onClick={() => edicao.aoNovaSubpasta(selecao.pasta.id)}
                  >
                    <IconeMais size={15} /> Subpasta
                  </button>
                )}
                {permite.gerir && (
                  <button
                    className="btn btn-secundario btn-pequeno"
                    onClick={() => edicao.aoCompartilhar(selecao)}
                  >
                    <IconeEquipe size={15} /> Compartilhar
                  </button>
                )}
                {permite.alterar && (
                  <>
                    <button
                      className="btn btn-secundario btn-pequeno"
                      onClick={() => edicao.aoDuplicarPasta(selecao.pasta)}
                    >
                      <IconeCopiar size={15} /> Duplicar
                    </button>
                    <button
                      className="btn btn-secundario btn-pequeno"
                      onClick={() => edicao.aoRenomearPasta(selecao.pasta)}
                    >
                      <IconeLapis size={15} /> Renomear
                    </button>
                    <button
                      className="btn btn-secundario btn-pequeno"
                      onClick={() => edicao.aoMover(selecao)}
                    >
                      <IconeMover size={15} /> Mover
                    </button>
                    <button
                      className="btn btn-perigo btn-pequeno"
                      onClick={() => edicao.aoExcluirPasta(selecao.pasta)}
                    >
                      <IconeLixeira size={15} /> Excluir
                    </button>
                  </>
                )}
              </div>
            )}
            {!permite.alterar && selecao.pasta.raiz && (
              <p className="arq-painel-nota">
                Esta é uma pasta liberada para você: dá para mexer no que está dentro, mas não nela.
              </p>
            )}
            {selecao.pasta.passagem && (
              <p className="arq-painel-nota">
                Aqui aparecem só as subpastas liberadas para você.
              </p>
            )}
          </>
        ) : (
          <>
            {podeGoogle && formato && (noGoogle ? (
              <>
                <a
                  className="btn btn-primario btn-bloco"
                  href={urlDoEditorGoogle(selecao.documento.nome, noGoogle.googleId)}
                  target="_blank"
                  rel="noopener"
                >
                  <LogoDrive size={16} /> Abrir no {formato.rotulo}
                </a>
                <button
                  className="btn btn-secundario btn-bloco"
                  onClick={() => void google.concluir(selecao.documento.id)}
                >
                  Concluir edição
                </button>
                <p className="arq-painel-nota">
                  Em edição no Google. O Radar salva as alterações aqui sozinho, a cada minuto.
                </p>
              </>
            ) : (
              <button
                className="btn btn-primario btn-bloco"
                onClick={() => void google.editar(selecao.documento)}
              >
                <LogoDrive size={16} /> Editar no {formato.rotulo}
              </button>
            ))}
            {aoAbrirNoEditor && (
              <button
                className="btn btn-primario btn-bloco"
                onClick={() => aoAbrirNoEditor(selecao.documento)}
              >
                <IconeLapis size={16} /> {permite.alterar ? 'Editar aqui no Radar' : 'Ler aqui no Radar'}
              </button>
            )}
            <a
              className={`btn ${aoAbrirNoEditor || podeGoogle ? 'btn-secundario' : 'btn-primario'} btn-bloco`}
              href={`/api/documentos/${selecao.documento.id}`}
              target="_blank"
              rel="noopener"
            >
              <IconeAbrirFora size={16} /> Abrir
            </a>
            <a
              className="btn btn-secundario btn-bloco"
              href={`/api/documentos/${selecao.documento.id}?baixar=1`}
            >
              <IconeBaixar size={16} /> Baixar
            </a>
            {edicao && (
              <div className="arq-acoes-grade">
                {permite.gerir && (
                  <button
                    className="btn btn-secundario btn-pequeno"
                    onClick={() => edicao.aoCompartilhar(selecao)}
                  >
                    <IconeEquipe size={15} /> Compartilhar
                  </button>
                )}
                {permite.alterar && (
                  <>
                    <button
                      className="btn btn-secundario btn-pequeno"
                      onClick={() => edicao.aoDuplicarDocumento(selecao.documento)}
                    >
                      <IconeCopiar size={15} /> Duplicar
                    </button>
                    <button
                      className="btn btn-secundario btn-pequeno"
                      onClick={() => edicao.aoRenomearDocumento(selecao.documento)}
                    >
                      <IconeLapis size={15} /> Renomear
                    </button>
                    <button
                      className="btn btn-secundario btn-pequeno"
                      onClick={() => edicao.aoMover(selecao)}
                    >
                      <IconeMover size={15} /> Mover
                    </button>
                    <button
                      className={`btn btn-perigo btn-pequeno${permite.gerir ? ' arq-acao-larga' : ''}`}
                      onClick={() => edicao.aoExcluirDocumento(selecao.documento)}
                    >
                      <IconeLixeira size={15} /> Excluir
                    </button>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

/* ══ Cor e emoji da pasta ════════════════════════════════════════════════ */

function Aparencia({
  pasta,
  aoMudar,
}: {
  pasta: PastaUI;
  aoMudar: (m: { cor?: string | null; emoji?: string | null }) => void;
}) {
  const [emojis, setEmojis] = useState(false);
  const [proprio, setProprio] = useState('');
  const corAtual = pasta.cor ?? 'azul';
  const erroProprio = proprio.trim() ? validarEmoji(proprio) : null;

  return (
    <div className="arq-aparencia">
      <div className="arq-aparencia-titulo">Cor</div>
      <div className="arq-cores" role="radiogroup" aria-label="Cor da pasta">
        {CORES_PASTA.map((c) => (
          <button
            key={c.id}
            role="radio"
            aria-checked={corAtual === c.id}
            className={`arq-cor${corAtual === c.id ? ' ativa' : ''}`}
            style={{ background: c.cor }}
            title={c.nome}
            aria-label={c.nome}
            onClick={() => corAtual !== c.id && aoMudar({ cor: c.id })}
          />
        ))}
      </div>

      <div className="arq-aparencia-titulo">Emoji</div>
      <div className="linha" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn btn-secundario btn-pequeno" onClick={() => setEmojis((v) => !v)}>
          {pasta.emoji ? <span className="arq-emoji-atual">{pasta.emoji}</span> : '😀'}{' '}
          {pasta.emoji ? 'Trocar emoji' : 'Escolher emoji'}
        </button>
        {pasta.emoji && (
          <button className="btn btn-plano btn-pequeno" onClick={() => aoMudar({ emoji: null })}>
            Remover
          </button>
        )}
      </div>

      {emojis && (
        <div className="arq-emojis">
          <div className="arq-emojis-grade">
            {EMOJIS_PASTA.map((e) => (
              <button
                key={e}
                className={`arq-emoji${pasta.emoji === e ? ' ativo' : ''}`}
                onClick={() => { aoMudar({ emoji: e }); setEmojis(false); }}
                aria-label={`Usar ${e}`}
              >
                {e}
              </button>
            ))}
          </div>
          <form
            className="arq-emoji-proprio"
            onSubmit={(ev) => {
              ev.preventDefault();
              if (!proprio.trim() || erroProprio) return;
              aoMudar({ emoji: proprio.trim() });
              setProprio('');
              setEmojis(false);
            }}
          >
            <input
              className="entrada"
              placeholder="Ou cole outro emoji"
              value={proprio}
              onChange={(e) => setProprio(e.target.value)}
              aria-label="Outro emoji"
            />
            <button className="btn btn-secundario btn-pequeno" disabled={!proprio.trim() || Boolean(erroProprio)}>
              Usar
            </button>
          </form>
          {erroProprio && <div className="arq-emoji-erro">{erroProprio}</div>}
        </div>
      )}
    </div>
  );
}

/* ══ Quem acessa (só gestores) ═══════════════════════════════════════════ */

type QuemAcessaResposta = {
  gestores: { id: string; nome: string; avatar: string | null; contaDeTeste: boolean }[];
  acessos: {
    id: string;
    usuario: { id: string; nome: string; avatar: string | null };
    nivel: 'ver' | 'editar';
    herdadoDe: { id: string; nome: string } | null;
  }[];
};

/**
 * Quem enxerga a pasta: os gestores (veem tudo) e quem tem liberação nela
 * ou numa pasta acima. É o lado "por pasta" da tela de Permissões.
 */
function QuemAcessa({ pastaId }: { pastaId: string }) {
  const [dados, setDados] = useState<QuemAcessaResposta | null>(null);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    let vivo = true;
    setDados(null);
    setErro(false);
    (async () => {
      const res = await fetch(`/api/documentos/permissoes?pastaId=${encodeURIComponent(pastaId)}`);
      const corpo = await res.json().catch(() => null);
      if (!vivo) return;
      if (!res.ok || !corpo) { setErro(true); return; }
      setDados(corpo);
    })();
    return () => { vivo = false; };
  }, [pastaId]);

  const gestores = dados?.gestores.filter((g) => !g.contaDeTeste) ?? [];

  return (
    <div className="arq-quem">
      <div className="arq-aparencia-titulo">Quem acessa esta pasta</div>
      {erro ? (
        <p className="arq-painel-vazio">Não foi possível carregar.</p>
      ) : !dados ? (
        <p className="arq-painel-vazio">Carregando…</p>
      ) : (
        <ul className="arq-quem-lista">
          {dados.acessos.map((a) => (
            <li key={a.id}>
              <Avatar nome={a.usuario.nome} avatar={a.usuario.avatar} tamanho="sm" />
              <div className="arq-quem-nome">
                <div>{a.usuario.nome}</div>
                <div className="arq-quem-detalhe">
                  {a.nivel === 'editar' ? 'Ver e editar' : 'Só ver'}
                  {a.herdadoDe ? ` · liberada em "${a.herdadoDe.nome}"` : ''}
                </div>
              </div>
            </li>
          ))}
          {gestores.length > 0 && (
            <li className="arq-quem-gestores">
              <div className="arq-quem-nome">
                <div>Gestores</div>
                <div className="arq-quem-detalhe">{gestores.map((g) => g.nome).join(', ')} · todas as pastas</div>
              </div>
            </li>
          )}
          {dados.acessos.length === 0 && (
            <li className="arq-quem-detalhe">Só os gestores. Libere na aba Permissões.</li>
          )}
        </ul>
      )}
    </div>
  );
}
