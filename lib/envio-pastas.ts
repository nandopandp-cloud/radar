/**
 * Leitura do que a pessoa quer enviar para a área de documentos, incluindo
 * pastas inteiras: cada arquivo vem com o caminho de subpastas relativo ao
 * ponto de partida, para a tela recriar a mesma estrutura no Radar.
 *
 * Só roda no navegador.
 */

export type ItemEnvio = {
  nome: string;
  /** Subpastas até o arquivo, a partir da pasta aberta. [] = direto nela. */
  pastas: string[];
  /** Bytes, quando já se sabe; nulo para o que ainda vai ser convertido (Google Docs). */
  tamanho: number | null;
  /**
   * O arquivo em si. Do computador, é imediato; do Google Drive, é baixado só
   * na hora de subir — assim uma pasta grande não ocupa a memória toda de uma vez.
   */
  obter: () => Promise<File>;
};

function doComputador(arquivo: File, pastas: string[]): ItemEnvio {
  return { nome: arquivo.name, pastas, tamanho: arquivo.size, obter: async () => arquivo };
}

export type Envio = {
  itens: ItemEnvio[];
  /** Toda pasta encontrada, inclusive as vazias, para recriar a estrutura inteira. */
  pastas: string[][];
};

/** Arquivos de sistema que o Windows e o macOS deixam nas pastas. */
const LIXO_DE_SISTEMA = new Set(['.ds_store', 'thumbs.db', 'desktop.ini', '.localized']);

export function ehLixoDeSistema(nome: string): boolean {
  const n = nome.toLowerCase();
  return LIXO_DE_SISTEMA.has(n) || n.startsWith('._') || n.startsWith('~$');
}

/**
 * O que foi escolhido no seletor. Com "Enviar pasta" (webkitdirectory), cada
 * arquivo traz webkitRelativePath "Pasta/sub/arquivo.xlsx".
 */
export function lerSelecao(lista: FileList | File[]): Envio {
  const itens = Array.from(lista).map((arquivo) => {
    const partes = (arquivo.webkitRelativePath || arquivo.name).split('/').filter(Boolean);
    return doComputador(arquivo, partes.slice(0, -1));
  });
  return { itens, pastas: itens.filter((i) => i.pastas.length > 0).map((i) => i.pastas) };
}

/* Tipos mínimos da API de entradas (FileSystemEntry), que o TypeScript do
 * projeto não declara por inteiro. */
type Entrada = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (ok: (f: File) => void, erro: (e: unknown) => void) => void;
  createReader?: () => {
    readEntries: (ok: (lista: Entrada[]) => void, erro: (e: unknown) => void) => void;
  };
};

/**
 * O que foi arrastado para a lista. Pastas arrastadas chegam em
 * dataTransfer.files como um "arquivo" de 0 bytes, sem conteúdo — por isso a
 * leitura usa as entradas (webkitGetAsEntry), que permitem descer nas pastas.
 *
 * As entradas precisam ser pegas de uma vez, ainda dentro do evento de soltar:
 * depois do primeiro `await` o navegador esvazia o dataTransfer.
 */
export async function lerArrastados(dt: DataTransfer): Promise<Envio> {
  const entradas: Entrada[] = [];
  for (const item of Array.from(dt.items)) {
    if (item.kind !== 'file') continue;
    const entrada = (item as DataTransferItem & { webkitGetAsEntry?: () => Entrada | null })
      .webkitGetAsEntry?.();
    if (entrada) entradas.push(entrada);
  }
  // Navegador sem a API de entradas: fica com os arquivos soltos, como antes.
  if (entradas.length === 0) return lerSelecao(dt.files);

  const envio: Envio = { itens: [], pastas: [] };
  await Promise.all(entradas.map((e) => descer(e, [], envio)));
  return envio;
}

async function descer(entrada: Entrada, caminho: string[], envio: Envio): Promise<void> {
  if (entrada.isFile && entrada.file) {
    const arquivo = await new Promise<File>((ok, erro) => entrada.file!(ok, erro));
    envio.itens.push(doComputador(arquivo, caminho));
    return;
  }
  if (entrada.isDirectory && entrada.createReader) {
    const leitor = entrada.createReader();
    const dentro = [...caminho, entrada.name];
    envio.pastas.push(dentro);
    // readEntries devolve em lotes (cerca de 100); vazio = acabou.
    for (;;) {
      const lote = await new Promise<Entrada[]>((ok, erro) => leitor.readEntries(ok, erro));
      if (lote.length === 0) break;
      await Promise.all(lote.map((e) => descer(e, dentro, envio)));
    }
  }
}
