'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArquivoIcone } from '@/components/ArquivoIcone';
import { IconeBusca, IconeDireita, IconeX } from '@/components/icones';
import type { PastaUI } from '@/lib/documentos';

/** Quantos resultados a busca de pastas mostra de uma vez. */
const MAXIMO_RESULTADOS = 60;

/**
 * Escolher para onde mover um arquivo ou uma pasta.
 *
 * Funciona como a janela "Mover" do Drive: a pessoa navega até a pasta de
 * destino (ou a encontra pela busca) e confirma "Mover para cá". A pasta que
 * está sendo movida e tudo abaixo dela aparecem bloqueados — mover para lá
 * criaria um ciclo. Arquivos não podem ir para o primeiro nível, que só tem pastas.
 */
export function ModalMover({
  nome,
  ehPasta,
  origemId,
  bloqueadas,
  pastas,
  filhasDe,
  caminhoDe,
  aoFechar,
  aoMover,
  escolher,
}: {
  nome: string;
  ehPasta: boolean;
  /** Onde o item está hoje (paiId da pasta ou pastaId do arquivo). */
  origemId: string | null;
  /** Ids que não podem ser destino: a própria pasta e as subpastas dela. */
  bloqueadas: Set<string>;
  pastas: PastaUI[];
  filhasDe: (id: string | null) => PastaUI[];
  caminhoDe: (id: string | null) => PastaUI[];
  aoFechar: () => void;
  aoMover: (destinoId: string | null) => Promise<void>;
  /**
   * Usa a janela só para escolher uma pasta (ex.: liberar acesso), em vez de
   * mover algo: troca os textos e não há "onde o item está hoje".
   */
  escolher?: { titulo: string; descricao: string; botao: string };
}) {
  const [aqui, setAqui] = useState<string | null>(origemId);
  const [busca, setBusca] = useState('');
  const [movendo, setMovendo] = useState(false);
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar.current(); };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, []);

  const termo = busca.trim().toLowerCase();
  const resultados = useMemo(() => {
    if (termo.length < 2) return null;
    const achadas: PastaUI[] = [];
    for (const p of pastas) {
      if (p.nome.toLowerCase().includes(termo)) achadas.push(p);
      if (achadas.length >= MAXIMO_RESULTADOS) break;
    }
    return achadas;
  }, [pastas, termo]);

  const caminho = caminhoDe(aqui);
  const itens = resultados ?? filhasDe(aqui);
  const naOrigem = !escolher && aqui === origemId;
  const destinoInvalido = (aqui !== null && bloqueadas.has(aqui)) || (!ehPasta && aqui === null);
  const podeMover = !movendo && !naOrigem && !destinoInvalido;

  const motivo = naOrigem
    ? `${ehPasta ? 'A pasta' : 'O arquivo'} já está aqui.`
    : destinoInvalido
      ? aqui === null
        ? escolher ? 'Abra a pasta que você quer escolher.' : 'Arquivos precisam ficar dentro de uma pasta.'
        : escolher ? 'Esta pasta não pode ser escolhida.' : 'Não dá para mover uma pasta para dentro dela mesma.'
      : null;

  async function mover() {
    setMovendo(true);
    try {
      await aoMover(aqui);
    } finally {
      setMovendo(false);
    }
  }

  return (
    <>
      <div className="veu" onClick={aoFechar} />
      <div
        className="drive-modal"
        role="dialog"
        aria-modal="true"
        aria-label={escolher ? escolher.titulo : `Mover ${nome}`}
      >
        <div className="drive-topo">
          <div>
            <div className="modal-titulo">{escolher ? escolher.titulo : `Mover ${ehPasta ? 'pasta' : 'arquivo'}`}</div>
            <div className="modal-sub">
              {escolher
                ? escolher.descricao
                : `“${nome}”. Abra a pasta de destino e clique em “Mover para cá”.`}
            </div>
          </div>
          <button className="btn-icone" onClick={aoFechar} aria-label="Fechar">
            <IconeX size={18} />
          </button>
        </div>

        <div className="drive-barra">
          {resultados ? (
            <div className="arq-caminho">
              <span className="arq-caminho-item atual">
                {resultados.length >= MAXIMO_RESULTADOS ? `${MAXIMO_RESULTADOS}+` : resultados.length}{' '}
                {resultados.length === 1 ? 'pasta encontrada' : 'pastas encontradas'}
              </span>
            </div>
          ) : (
            <div className="arq-caminho">
              <button className="arq-caminho-item" onClick={() => setAqui(null)}>Documentos</button>
              {caminho.map((p) => (
                <span key={p.id} className="arq-caminho-parte">
                  <IconeDireita size={14} />
                  <button
                    className={`arq-caminho-item${p.id === aqui ? ' atual' : ''}`}
                    onClick={() => setAqui(p.id)}
                  >
                    {p.nome}
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="arq-busca arq-busca-lateral">
            <IconeBusca size={15} />
            <input
              className="entrada"
              placeholder="Buscar pasta…"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              autoFocus
            />
          </div>
        </div>

        <div className="drive-lista">
          {itens.length === 0 ? (
            <div className="vazio">
              <p className="vazio-texto">
                {resultados
                  ? 'Nenhuma pasta com esse nome.'
                  : escolher ? 'Sem subpastas aqui.' : 'Sem subpastas aqui. Você pode mover para esta pasta.'}
              </p>
            </div>
          ) : (
            <ul className="drive-itens">
              {itens.map((p) => {
                const bloqueada = bloqueadas.has(p.id);
                const onde = resultados ? caminhoDe(p.paiId).map((c) => c.nome).join(' › ') : null;
                return (
                  <li key={p.id}>
                    <button
                      className="drive-item"
                      onClick={() => { setAqui(p.id); setBusca(''); }}
                      disabled={bloqueada}
                      title={bloqueada
                        ? escolher ? 'Esta pasta já está liberada' : 'É a pasta que você está movendo (ou está dentro dela)'
                        : undefined}
                    >
                      <ArquivoIcone tipo="pasta" size={15} corPasta={p.cor} emoji={p.emoji} />
                      <span className="drive-item-nome">
                        {p.nome}
                        {onde && <span className="arq-mover-onde">{onde || 'Primeiro nível'}</span>}
                      </span>
                      {bloqueada
                        ? <span className="drive-item-meta">{escolher ? 'Já liberada' : 'Sendo movida'}</span>
                        : <IconeDireita size={15} className="drive-item-seta" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="drive-rodape">
          <span className="texto-suave arq-mover-motivo">
            {motivo ?? `${escolher ? 'Pasta' : 'Destino'}: ${caminho.at(-1)?.nome ?? 'Documentos (primeiro nível)'}`}
          </span>
          <div className="linha">
            <button className="btn btn-secundario" onClick={aoFechar}>Cancelar</button>
            <button className="btn btn-primario" onClick={mover} disabled={!podeMover}>
              {movendo ? 'Aguarde…' : escolher ? escolher.botao : 'Mover para cá'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
