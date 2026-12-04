'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArquivoIcone } from '@/components/ArquivoIcone';
import { IconeBaixo, IconeBusca, IconeDireita, IconeX } from '@/components/icones';
import type { NivelAcesso, PastaUI } from '@/lib/documentos';

/** Quantos resultados a busca mostra de uma vez. */
const MAXIMO_RESULTADOS = 80;

export type EscolhaDeAcesso =
  | { tipo: 'inteira'; nivel: NivelAcesso }
  | { tipo: 'subpastas'; pastaIds: string[]; nivel: NivelAcesso };

/**
 * O que liberar dentro de uma pasta para uma pessoa, com chaves liga/desliga.
 *
 * "Pasta inteira" ligada: a pessoa vê a pasta e tudo o que há dentro.
 * Desligada: cada subpasta tem a sua chave — a pessoa entra na pasta e vê só
 * as subpastas ligadas (ex.: CLIENTES com 3 dos 10 clientes). Dá para descer
 * um nível e ligar só uma parte de um cliente. Uma subpasta ligada já leva
 * tudo o que há dentro dela; as de dentro aparecem ligadas e travadas.
 */
export function ModalSubpastas({
  pessoa,
  entrada,
  filhasDe,
  caminhoDe,
  inicial,
  aoFechar,
  aoSalvar,
}: {
  pessoa: string;
  entrada: PastaUI;
  filhasDe: (id: string | null) => PastaUI[];
  caminhoDe: (id: string | null) => PastaUI[];
  /** O que a pessoa já tem nesta pasta, para a janela abrir mostrando o estado atual. */
  inicial: EscolhaDeAcesso;
  aoFechar: () => void;
  aoSalvar: (escolha: EscolhaDeAcesso) => Promise<void>;
}) {
  const [inteira, setInteira] = useState(inicial.tipo === 'inteira');
  const [nivel, setNivel] = useState<NivelAcesso>(inicial.nivel);
  const [ligadas, setLigadas] = useState<Set<string>>(
    new Set(inicial.tipo === 'subpastas' ? inicial.pastaIds : []),
  );
  const [abertas, setAbertas] = useState<Set<string>>(new Set());
  const [busca, setBusca] = useState('');
  const [salvando, setSalvando] = useState(false);
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar.current(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, []);

  /* Ao abrir, mostra aberto o caminho até o que já está ligado lá embaixo. */
  useEffect(() => {
    if (inicial.tipo !== 'subpastas') return;
    const nova = new Set<string>();
    for (const id of inicial.pastaIds) {
      for (const p of caminhoDe(id)) {
        if (p.id !== id && p.id !== entrada.id) nova.add(p.id);
      }
    }
    setAbertas(nova);
    // Só na abertura.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Pastas entre a entrada e esta (sem incluir nenhuma das duas). */
  const acimaDentro = (id: string) => {
    const c = caminhoDe(id);
    const i = c.findIndex((p) => p.id === entrada.id);
    return c.slice(i + 1, -1);
  };

  /** Ligada por herança: alguma pasta acima dela (dentro da entrada) está ligada. */
  const herdada = (id: string) => acimaDentro(id).some((p) => ligadas.has(p.id));

  /** Quantas ligadas há abaixo desta, para mostrar "2 dentro" numa pasta desligada. */
  const ligadasAbaixo = (id: string) =>
    [...ligadas].filter((l) => l !== id && acimaDentro(l).some((p) => p.id === id)).length;

  function alternar(id: string) {
    setLigadas((atual) => {
      const nova = new Set(atual);
      if (nova.has(id)) {
        nova.delete(id);
      } else {
        nova.add(id);
        // Ligar uma pasta já cobre tudo abaixo dela.
        for (const l of atual) if (acimaDentro(l).some((p) => p.id === id)) nova.delete(l);
      }
      return nova;
    });
  }

  const termo = busca.trim().toLowerCase();
  const resultados = useMemo(() => {
    if (termo.length < 2) return null;
    const achadas: PastaUI[] = [];
    const fila = [...filhasDe(entrada.id)];
    while (fila.length && achadas.length < MAXIMO_RESULTADOS) {
      const p = fila.shift()!;
      if (p.nome.toLowerCase().includes(termo)) achadas.push(p);
      fila.push(...filhasDe(p.id));
    }
    return achadas;
  }, [termo, filhasDe, entrada.id]);

  const filhas = filhasDe(entrada.id);
  const ligadasNoPrimeiroNivel = filhas.filter((f) => ligadas.has(f.id)).length;
  const podeSalvar = !salvando && (inteira || ligadas.size > 0 || inicial.tipo === 'subpastas');

  async function salvar() {
    setSalvando(true);
    try {
      await aoSalvar(inteira ? { tipo: 'inteira', nivel } : { tipo: 'subpastas', pastaIds: [...ligadas], nivel });
    } finally {
      setSalvando(false);
    }
  }

  const linha = (p: PastaUI, profundidade: number, comCaminho = false) => {
    const temFilhas = filhasDe(p.id).length > 0;
    const aberta = abertas.has(p.id);
    const porHeranca = herdada(p.id);
    const ligada = ligadas.has(p.id) || porHeranca;
    const abaixo = ligada ? 0 : ligadasAbaixo(p.id);
    return (
      <li key={p.id}>
        <div className="sub-linha" style={{ paddingLeft: 8 + profundidade * 20 }}>
          {!comCaminho && (
            <button
              className="arq-no-seta"
              onClick={() => setAbertas((a) => {
                const nova = new Set(a);
                if (nova.has(p.id)) nova.delete(p.id); else nova.add(p.id);
                return nova;
              })}
              style={temFilhas ? undefined : { visibility: 'hidden' }}
              aria-label={aberta ? `Recolher ${p.nome}` : `Ver subpastas de ${p.nome}`}
            >
              {aberta ? <IconeBaixo size={14} /> : <IconeDireita size={14} />}
            </button>
          )}
          <ArquivoIcone tipo="pasta" size={14} corPasta={p.cor} emoji={p.emoji} />
          <span className="sub-nome">
            {p.nome}
            {comCaminho && (
              <span className="arq-mover-onde">{acimaDentro(p.id).map((c) => c.nome).join(' › ') || entrada.nome}</span>
            )}
          </span>
          {abaixo > 0 && <span className="sub-dentro">{abaixo} dentro</span>}
          <button
            role="switch"
            aria-checked={ligada}
            className={`interruptor${ligada ? ' ligado' : ''}`}
            onClick={() => alternar(p.id)}
            disabled={porHeranca}
            title={porHeranca ? 'Liberada junto com a pasta de cima' : ligada ? 'Liberada — clique para tirar' : 'Clique para liberar'}
            aria-label={`${ligada ? 'Tirar' : 'Liberar'} ${p.nome}`}
          >
            <span className="interruptor-bolinha" />
          </button>
        </div>
        {!comCaminho && aberta && temFilhas && (
          <ul className="sub-lista">{filhasDe(p.id).map((f) => linha(f, profundidade + 1))}</ul>
        )}
      </li>
    );
  };

  return (
    <>
      <div className="veu" onClick={aoFechar} />
      <div className="drive-modal" role="dialog" aria-modal="true" aria-label={`Acesso de ${pessoa} a ${entrada.nome}`}>
        <div className="drive-topo">
          <div>
            <div className="modal-titulo">{pessoa} em “{entrada.nome}”</div>
            <div className="modal-sub">
              Ligue a pasta inteira ou só as subpastas que a pessoa pode ver. Nada acima desta pasta aparece para ela.
            </div>
          </div>
          <button className="btn-icone" onClick={aoFechar} aria-label="Fechar">
            <IconeX size={18} />
          </button>
        </div>

        <div className="sub-topo">
          <div className="sub-linha sub-inteira">
            <ArquivoIcone tipo="pasta" size={15} corPasta={entrada.cor} emoji={entrada.emoji} />
            <span className="sub-nome">
              Pasta inteira
              <span className="arq-mover-onde">
                {inteira ? 'Vê tudo o que há em ' : 'Vê só as subpastas ligadas abaixo, dentro de '}
                {entrada.nome}
              </span>
            </span>
            <button
              role="switch"
              aria-checked={inteira}
              className={`interruptor${inteira ? ' ligado' : ''}`}
              onClick={() => setInteira((v) => !v)}
              aria-label="Liberar a pasta inteira"
            >
              <span className="interruptor-bolinha" />
            </button>
          </div>

          <div className="sub-nivel">
            <span>Dentro do que estiver liberado:</span>
            <div className="alternador">
              <button
                className="alternador-opcao"
                aria-pressed={nivel === 'editar'}
                onClick={() => setNivel('editar')}
              >
                Ver e editar
              </button>
              <button
                className="alternador-opcao"
                aria-pressed={nivel === 'ver'}
                onClick={() => setNivel('ver')}
              >
                Só ver e baixar
              </button>
            </div>
          </div>
        </div>

        {!inteira && (
          <>
            <div className="drive-barra">
              <span className="texto-suave">
                {filhas.length === 0
                  ? 'Esta pasta não tem subpastas.'
                  : `${ligadasNoPrimeiroNivel} de ${filhas.length} subpastas ligadas`
                    + (ligadas.size > ligadasNoPrimeiroNivel ? ` (+${ligadas.size - ligadasNoPrimeiroNivel} mais abaixo)` : '')}
              </span>
              <div className="arq-busca arq-busca-lateral">
                <IconeBusca size={15} />
                <input
                  className="entrada"
                  placeholder="Buscar subpasta…"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  autoFocus
                />
              </div>
            </div>
            <div className="drive-lista">
              {resultados ? (
                resultados.length === 0
                  ? <div className="vazio"><p className="vazio-texto">Nenhuma subpasta com esse nome.</p></div>
                  : <ul className="sub-lista">{resultados.map((p) => linha(p, 0, true))}</ul>
              ) : (
                <ul className="sub-lista">{filhas.map((p) => linha(p, 0))}</ul>
              )}
            </div>
          </>
        )}

        <div className="drive-rodape">
          <span className="texto-suave">
            {inteira
              ? 'A pasta inteira fica liberada.'
              : ligadas.size === 0
                ? inicial.tipo === 'subpastas' ? 'Sem nada ligado, o acesso a esta pasta é retirado.' : 'Ligue ao menos uma subpasta.'
                : `${ligadas.size} ${ligadas.size === 1 ? 'pasta liberada' : 'pastas liberadas'} aqui dentro.`}
          </span>
          <div className="linha">
            <button className="btn btn-secundario" onClick={aoFechar}>Cancelar</button>
            <button className="btn btn-primario" onClick={salvar} disabled={!podeSalvar}>
              {salvando ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
