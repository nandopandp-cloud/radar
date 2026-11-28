'use client';

import { ArquivoIcone } from '@/components/ArquivoIcone';
import {
  IconeAbrirFora, IconeBaixar, IconeLapis, IconeLixeira, IconeMais, IconePasta, IconeX,
} from '@/components/icones';
import {
  dataDocumento, tamanhoDocumento, tipoVisual, type DocumentoUI, type PastaUI,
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

/** Detalhes e ações do que está selecionado na área de documentos. */
export function PainelArquivo({
  selecao,
  caminho,
  totais,
  aoFechar,
  aoAbrirPasta,
  aoNovaSubpasta,
  aoRenomearPasta,
  aoExcluirPasta,
  aoRenomearDocumento,
  aoExcluirDocumento,
}: {
  selecao: Selecao;
  /** Pastas acima do item, da raiz até a que o contém. */
  caminho: PastaUI[];
  totais: { subpastas: number; arquivos: number } | null;
  aoFechar: () => void;
  aoAbrirPasta: (id: string) => void;
  aoNovaSubpasta: (paiId: string) => void;
  aoRenomearPasta: (p: PastaUI) => void;
  aoExcluirPasta: (p: PastaUI) => void;
  aoRenomearDocumento: (d: DocumentoUI) => void;
  aoExcluirDocumento: (d: DocumentoUI) => void;
}) {
  const ehPasta = selecao.tipo === 'pasta';
  const nome = ehPasta ? selecao.pasta.nome : selecao.documento.nome;
  const tipo = ehPasta ? 'pasta' : tipoVisual(selecao.documento.nome, selecao.documento.tipo);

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
        <ArquivoIcone tipo={tipo} size={ehPasta ? 22 : 20} />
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
            <button
              className="btn btn-secundario btn-bloco"
              onClick={() => aoNovaSubpasta(selecao.pasta.id)}
            >
              <IconeMais size={16} /> Nova subpasta
            </button>
            <div className="arq-acoes-grade">
              <button
                className="btn btn-secundario btn-pequeno"
                onClick={() => aoRenomearPasta(selecao.pasta)}
              >
                <IconeLapis size={15} /> Renomear
              </button>
              <button
                className="btn btn-perigo btn-pequeno"
                onClick={() => aoExcluirPasta(selecao.pasta)}
              >
                <IconeLixeira size={15} /> Excluir
              </button>
            </div>
          </>
        ) : (
          <>
            <a
              className="btn btn-primario btn-bloco"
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
            <div className="arq-acoes-grade">
              <button
                className="btn btn-secundario btn-pequeno"
                onClick={() => aoRenomearDocumento(selecao.documento)}
              >
                <IconeLapis size={15} /> Renomear
              </button>
              <button
                className="btn btn-perigo btn-pequeno"
                onClick={() => aoExcluirDocumento(selecao.documento)}
              >
                <IconeLixeira size={15} /> Excluir
              </button>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
