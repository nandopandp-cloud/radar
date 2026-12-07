/**
 * Arquivos de texto da área de documentos: quais abrem no editor do Radar e
 * como ler e gravar sem estragar a codificação.
 *
 * Muito arquivo de bloco de notas no Windows vem em "ANSI" (Windows-1252), não
 * em UTF-8. Ler como UTF-8 troca os acentos por "�" — e salvar assim destruiria
 * o arquivo. Por isso a leitura detecta a codificação e a gravação devolve o
 * arquivo na mesma, com as mesmas quebras de linha.
 */

/** Extensões que abrem no editor de texto. */
const EXTENSOES = new Set([
  'txt', 'csv', 'tsv', 'md', 'xml', 'json', 'log', 'ini', 'cfg', 'conf', 'sql', 'ofx', 'rem', 'ret',
  'html', 'htm', 'css', 'js', 'yaml', 'yml', 'rec', 'dec', 'sped',
]);

/** Acima disso o editor não abre (o navegador e a Vercel sofrem com textos enormes). */
export const TAMANHO_MAXIMO_TEXTO = 2 * 1024 * 1024;

export function ehTextoEditavel(nome: string): boolean {
  const ext = nome.includes('.') ? nome.split('.').pop()!.toLowerCase() : '';
  return EXTENSOES.has(ext);
}

export type Codificacao = 'utf-8' | 'utf-8-bom' | 'windows-1252';

/* Os 32 caracteres que o Windows-1252 põe em 0x80–0x9F (o resto bate com o Latin-1). */
const CP1252_ESPECIAIS: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87,
  0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91,
  0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98,
  0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};

/** Lê os bytes como texto, descobrindo se é UTF-8 (com ou sem BOM) ou Windows-1252. */
export function decodificar(bytes: Uint8Array): { texto: string; codificacao: Codificacao; crlf: boolean } {
  let texto: string;
  let codificacao: Codificacao;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    texto = new TextDecoder('utf-8').decode(bytes.subarray(3));
    codificacao = 'utf-8-bom';
  } else {
    try {
      texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      codificacao = 'utf-8';
    } catch {
      texto = new TextDecoder('windows-1252').decode(bytes);
      codificacao = 'windows-1252';
    }
  }
  const crlf = texto.includes('\r\n');
  return { texto: texto.replace(/\r\n/g, '\n'), codificacao, crlf };
}

/**
 * Devolve o texto em bytes na codificação original. Em Windows-1252, o que
 * não existir nela (emoji, por exemplo) vira "?" — e é contado, para avisar.
 */
export function codificar(
  texto: string,
  codificacao: Codificacao,
  crlf: boolean,
): { bytes: Uint8Array; perdidos: number } {
  const final = crlf ? texto.replace(/\r?\n/g, '\r\n') : texto;
  if (codificacao !== 'windows-1252') {
    const corpo = new TextEncoder().encode(final);
    if (codificacao === 'utf-8') return { bytes: corpo, perdidos: 0 };
    const comBom = new Uint8Array(corpo.length + 3);
    comBom.set([0xef, 0xbb, 0xbf]);
    comBom.set(corpo, 3);
    return { bytes: comBom, perdidos: 0 };
  }
  const saida: number[] = [];
  let perdidos = 0;
  for (const ch of final) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80 || (c >= 0xa0 && c <= 0xff)) saida.push(c);
    else if (CP1252_ESPECIAIS[c] !== undefined) saida.push(CP1252_ESPECIAIS[c]);
    else { saida.push(0x3f); perdidos++; }
  }
  return { bytes: Uint8Array.from(saida), perdidos };
}
