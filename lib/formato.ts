/**
 * Formatação do texto do chat, no estilo do WhatsApp/Slack:
 *   *negrito*  _itálico_  ~tachado~  `código`  ```bloco de código```
 *   [texto](https://link)   - item de lista   1. item numerado   > citação
 *
 * Fica no texto puro (é o que vai para o banco e para a edição); a tela
 * interpreta na hora de mostrar. Aqui só o que serve aos dois lados.
 */

/** Tira as marcas de formatação: para prévias, avisos e o trecho citado. */
export function semFormatacao(texto: string): string {
  return texto
    .replace(/```([\s\S]*?)```/g, '$1')
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/(^|[^\p{L}\p{N}*])\*(?=\S)([^*\n]*?\S)\*(?![\p{L}\p{N}*])/gu, '$1$2')
    .replace(/(^|[^\p{L}\p{N}_])_(?=\S)([^_\n]*?\S)_(?![\p{L}\p{N}_])/gu, '$1$2')
    .replace(/(^|[^\p{L}\p{N}~])~(?=\S)([^~\n]*?\S)~(?![\p{L}\p{N}~])/gu, '$1$2')
    .replace(/^\s*(?:[-•]|\d+[.)])\s+/gm, '')
    .replace(/^>\s?/gm, '');
}
