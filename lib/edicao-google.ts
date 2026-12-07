/**
 * Quais arquivos do Radar podem ser editados no Google Docs/Planilhas/
 * Apresentações, em que tipo do Google cada um vira e em que formato volta.
 * Vale dos dois lados (tela e API).
 */

type Formato = {
  /** Tipo nativo do Google para onde o arquivo é convertido ao abrir. */
  google: string;
  /** Trecho da URL do editor: docs.google.com/<editor>/d/<id>/edit */
  editor: 'document' | 'spreadsheets' | 'presentation';
  /** Formato em que o Google devolve, igual ao original. */
  exportar: string;
  rotulo: string;
};

const DOC = 'application/vnd.google-apps.document';
const PLANILHA = 'application/vnd.google-apps.spreadsheet';
const APRESENTACAO = 'application/vnd.google-apps.presentation';

const FORMATOS: Record<string, Formato> = {
  docx: { google: DOC, editor: 'document', rotulo: 'Google Docs',
    exportar: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  odt: { google: DOC, editor: 'document', rotulo: 'Google Docs',
    exportar: 'application/vnd.oasis.opendocument.text' },
  xlsx: { google: PLANILHA, editor: 'spreadsheets', rotulo: 'Google Planilhas',
    exportar: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  ods: { google: PLANILHA, editor: 'spreadsheets', rotulo: 'Google Planilhas',
    exportar: 'application/x-vnd.oasis.opendocument.spreadsheet' },
  pptx: { google: APRESENTACAO, editor: 'presentation', rotulo: 'Google Apresentações',
    exportar: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  odp: { google: APRESENTACAO, editor: 'presentation', rotulo: 'Google Apresentações',
    exportar: 'application/vnd.oasis.opendocument.presentation' },
};

/** O Google só converte de volta arquivos de até 10 MB. */
export const TAMANHO_MAXIMO_GOOGLE = 10 * 1024 * 1024;

function extensao(nome: string): string {
  return nome.includes('.') ? nome.split('.').pop()!.toLowerCase() : '';
}

/** Formato de edição no Google, ou null se o arquivo não pode ir para lá. */
export function formatoGoogle(nome: string): Formato | null {
  return FORMATOS[extensao(nome)] ?? null;
}

export function urlDoEditorGoogle(nome: string, googleId: string): string {
  const f = formatoGoogle(nome);
  return `https://docs.google.com/${f?.editor ?? 'document'}/d/${googleId}/edit`;
}

/** Sessão de edição no Google, como a tela a recebe. */
export type EdicaoGoogleUI = {
  id: string;
  documentoId: string;
  googleId: string;
  nome: string;
  pastaId: string;
  /** Data da última vez que o Radar trouxe a versão do Google. */
  googleModificadoEm: string | null;
  sincronizadoEm: string | null;
};
