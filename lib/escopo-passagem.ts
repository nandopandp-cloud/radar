/**
 * A regra de visibilidade das pastas de passagem, separada do banco para
 * poder ser testada sozinha (usada por escopoDe em lib/documentos-servidor.ts).
 *
 * Recebe as pastas liberadas por inteiro, as entradas de passagem e, para cada
 * uma delas, a lista das pastas acima (da mãe até o primeiro nível). Devolve o
 * que aparece no primeiro nível da árvore da pessoa e quais pastas são só
 * caminho (passagem).
 */
export function topoEPassagem(
  liberadas: Set<string>,
  entradas: Set<string>,
  cadeias: Map<string, string[]>,
): { topo: Set<string>; passagem: Set<string> } {
  const topo = new Set<string>();
  const passagem = new Set<string>();
  for (const [origem, acima] of cadeias) {
    // Já está dentro de uma pasta liberada por inteiro: não muda nada.
    if (acima.some((id) => liberadas.has(id))) continue;
    // A entrada de passagem mais alta acima dela define por onde ela aparece.
    let k = -1;
    acima.forEach((id, i) => { if (entradas.has(id)) k = i; });
    if (entradas.has(origem)) {
      // Entrada de passagem: aparece no topo se não estiver dentro de outra.
      if (k === -1) { topo.add(origem); passagem.add(origem); }
      continue;
    }
    if (k === -1) {
      topo.add(origem);
    } else {
      for (const id of acima.slice(0, k + 1)) passagem.add(id);
    }
  }
  return { topo, passagem };
}
