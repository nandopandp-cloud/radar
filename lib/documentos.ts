import type { TipoArquivo } from '@/lib/drive-demo';

/**
 * Regras da área de documentos que valem dos dois lados (tela e API).
 * Nada aqui fala com banco ou R2 — isso fica em lib/documentos-servidor.ts.
 */

/** Teto por arquivo enviado pela tela (1 GB). O R2 aceita até 5 GB num envio só. */
export const TAMANHO_MAXIMO_DOCUMENTO = 1024 * 1024 * 1024;
export const TAMANHO_MAXIMO_DOCUMENTO_TEXTO = '1 GB';

/** Quantos arquivos uma leva de upload aceita de uma vez. */
export const MAXIMO_POR_ENVIO = 50;

export type PastaUI = {
  id: string;
  nome: string;
  paiId: string | null;
  /** Arquivos direto nesta pasta (sem contar subpastas). */
  arquivos: number;
  atualizadoEm: string;
  criadoEm: string;
  criadoPorNome: string | null;
};

export type DocumentoUI = {
  id: string;
  pastaId: string;
  nome: string;
  tipo: string;
  tamanho: number;
  origem: 'upload' | 'drive';
  autorNome: string;
  modificadoEm: string;
  criadoEm: string;
};

/** Nome de pasta válido: sem barras, sem espaço nas pontas, até 120 caracteres. */
export function validarNomePasta(nome: string): string | null {
  const limpo = nome.trim();
  if (!limpo) return 'Dê um nome à pasta.';
  if (limpo.length > 120) return 'Use no máximo 120 caracteres.';
  if (/[/\\]/.test(limpo)) return 'O nome não pode ter barras.';
  return null;
}

/** Comparação de nomes que ignora caixa e acento: "Fiscal" e "FISCAL" são a mesma pasta. */
export function mesmoNome(a: string, b: string): boolean {
  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
  return norm(a) === norm(b);
}

const POR_EXTENSAO: Record<string, TipoArquivo> = {
  xls: 'planilha', xlsx: 'planilha', xlsm: 'planilha', csv: 'planilha', ods: 'planilha',
  doc: 'documento', docx: 'documento', odt: 'documento', rtf: 'documento', txt: 'documento',
  ppt: 'apresentacao', pptx: 'apresentacao', odp: 'apresentacao',
  pdf: 'pdf',
  png: 'imagem', jpg: 'imagem', jpeg: 'imagem', gif: 'imagem', webp: 'imagem',
  heic: 'imagem', bmp: 'imagem', tif: 'imagem', tiff: 'imagem', svg: 'imagem',
};

/** O ícone de cada arquivo, pela extensão do nome e, sem ela, pelo tipo MIME. */
export function tipoVisual(nome: string, mime = ''): TipoArquivo {
  const ext = nome.includes('.') ? nome.split('.').pop()!.toLowerCase() : '';
  if (POR_EXTENSAO[ext]) return POR_EXTENSAO[ext];
  if (mime === 'application/pdf') return 'pdf';
  if (mime.startsWith('image/')) return 'imagem';
  if (mime.includes('spreadsheet') || mime.includes('excel')) return 'planilha';
  if (mime.includes('presentation') || mime.includes('powerpoint')) return 'apresentacao';
  if (mime.includes('word') || mime.startsWith('text/')) return 'documento';
  return 'outro';
}

/** Tipo MIME pela extensão — o importador não tem navegador para dizer qual é. */
const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  txt: 'text/plain', rtf: 'application/rtf', xml: 'application/xml', html: 'text/html',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', heic: 'image/heic', bmp: 'image/bmp', tif: 'image/tiff',
  tiff: 'image/tiff', svg: 'image/svg+xml',
  zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed',
  mp4: 'video/mp4', mov: 'video/quicktime', mp3: 'audio/mpeg',
  ofx: 'application/x-ofx',
};

export function mimePorNome(nome: string): string {
  const ext = nome.includes('.') ? nome.split('.').pop()!.toLowerCase() : '';
  return MIME[ext] ?? 'application/octet-stream';
}

/** Tamanho legível com unidade até GB: 980 B, 12 KB, 2,4 MB, 1,2 GB. */
export function tamanhoDocumento(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1).replace('.', ',')} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2).replace('.', ',')} GB`;
}

/** "21/09/2026 11:03", no fuso de Brasília. */
export function dataDocumento(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo',
  }).format(new Date(iso)).replace(',', '');
}
