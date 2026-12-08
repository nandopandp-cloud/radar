import { guardar, lerGuardado } from '@/lib/guardado-local';
import type { Demanda } from '@/lib/tipos';

/**
 * A lista de demandas guardada no navegador (uma cópia por filtro de pessoa).
 * Manda a marca da cópia e recebe só o que mudou — ver lib/demandas-lista.ts.
 */

type Guardada = { usuario: string; marca: unknown; demandas: Demanda[] };

type Mudancas = {
  demandas: Demanda[];
  ids: string[] | null;
  comentarios: [string, number][] | null;
  colaboradores: [string, { usuario: { id: string; nome: string } }[]][] | null;
  recorrencias: { regras: NonNullable<Demanda['recorrencia']>[]; de: [string, string][] } | null;
};

/** Mais que isso faltando na cópia: sai mais barato pedir a lista inteira. */
const MAXIMO_PEDIDAS = 200;

const paraBase64Url = (t: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(t))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function ordenar(lista: Demanda[]) {
  // A mesma ordem do servidor: prazo e, no empate, a mais antiga primeiro.
  return lista.sort((a, b) => (a.prazo < b.prazo ? -1 : a.prazo > b.prazo ? 1 : a.criadoEm < b.criadoEm ? -1 : a.criadoEm > b.criadoEm ? 1 : 0));
}

/** Junta as mudanças à cópia. Null quando o melhor é pedir a lista inteira. */
export async function aplicar(antes: Demanda[], m: Mudancas, filtro: URLSearchParams): Promise<Demanda[] | null> {
  const porId = new Map(antes.map((d) => [d.id, d]));
  for (const d of m.demandas) porId.set(d.id, d);
  if (m.ids) {
    const existem = new Set(m.ids);
    for (const id of [...porId.keys()]) if (!existem.has(id)) porId.delete(id);
    // Entrou na lista sem ter sido alterada (menção, colaboração, filtro): pede só essas.
    const faltam = m.ids.filter((id) => !porId.has(id));
    if (faltam.length > MAXIMO_PEDIDAS) return null;
    if (faltam.length > 0) {
      const p = new URLSearchParams(filtro);
      p.set('ids', faltam.join(','));
      const res = await fetch(`/api/demandas?${p}`, { cache: 'no-store' });
      if (!res.ok) return null;
      const novas: Demanda[] = await res.json();
      for (const d of novas) porId.set(d.id, d);
    }
  }
  let lista = [...porId.values()];
  if (m.comentarios) {
    const n = new Map(m.comentarios);
    lista = lista.map((d) => ({ ...d, _count: { comentarios: n.get(d.id) ?? 0 } }));
  }
  if (m.colaboradores) {
    const c = new Map(m.colaboradores);
    lista = lista.map((d) => ({ ...d, colaboradores: c.get(d.id) ?? [] }));
  }
  if (m.recorrencias) {
    const regras = new Map(m.recorrencias.regras.map((r) => [r.id, r]));
    const de = new Map(m.recorrencias.de);
    lista = lista.map((d) => {
      const id = de.get(d.id) ?? null;
      return { ...d, recorrenciaId: id, recorrencia: id ? regras.get(id) ?? null : null };
    });
  }
  return ordenar(lista);
}

export async function carregarListaDemandas(usuarioId: string, autorId: string | null, inteira = false): Promise<Demanda[]> {
  const chave = `demandas:${autorId ?? 'TODOS'}`;
  const guardada = inteira ? null : await lerGuardado<Guardada>(chave);
  const minha = guardada && guardada.usuario === usuarioId && guardada.marca ? guardada : null;

  const filtro = new URLSearchParams();
  if (autorId) filtro.set('autorId', autorId);
  const params = new URLSearchParams(filtro);
  params.set('desde', minha ? paraBase64Url(JSON.stringify(minha.marca)) : '');
  const res = await fetch(`/api/demandas?${params}`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Falha ao carregar as demandas.');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r: any = await res.json();

  let lista: Demanda[];
  if (r?.tipo === 'inteira' && Array.isArray(r.demandas)) {
    lista = r.demandas;
  } else if (r?.tipo === 'igual' && minha) {
    lista = minha.demandas;
  } else if (r?.tipo === 'mudancas' && minha) {
    const juntas = await aplicar(minha.demandas, r, filtro);
    if (!juntas) return carregarListaDemandas(usuarioId, autorId, true);
    lista = juntas;
  } else {
    if (inteira) throw new Error('Falha ao carregar as demandas.');
    return carregarListaDemandas(usuarioId, autorId, true);
  }
  void guardar(chave, { usuario: usuarioId, marca: r.marca, demandas: lista } satisfies Guardada);
  return lista;
}
