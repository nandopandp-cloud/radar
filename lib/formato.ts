/**
 * Formatação do texto do chat. A pessoa vê o resultado (negrito, cor, link…)
 * num editor; por baixo, o texto guarda marcas no estilo WhatsApp/Slack, que
 * é o que vai para o banco:
 *   *negrito*  _itálico_  ~tachado~  `código`  ```bloco de código```
 *   [texto](https://link)   {{verde:texto colorido}}   {{@idDaPessoa:Nome}} (menção)
 *   - item de lista   1. item numerado   > citação
 *
 * Aqui fica o que serve aos dois lados (navegador e servidor): a leitura das
 * marcas numa árvore, o texto sem marcas e o HTML (escapado) para o editor.
 */

/** Cores de texto disponíveis; no texto ficam como {{verde:texto}}. */
export const CORES_TEXTO = [
  { nome: 'vermelho', rotulo: 'Vermelho', hex: '#dc2626' },
  { nome: 'laranja', rotulo: 'Laranja', hex: '#ea580c' },
  { nome: 'verde', rotulo: 'Verde', hex: '#16a34a' },
  { nome: 'azul', rotulo: 'Azul', hex: '#2563eb' },
  { nome: 'roxo', rotulo: 'Roxo', hex: '#9333ea' },
  { nome: 'cinza', rotulo: 'Cinza', hex: '#64748b' },
] as const;
export type NomeCor = (typeof CORES_TEXTO)[number]['nome'];

export const MARCA_COR = /\{\{(vermelho|laranja|verde|azul|roxo|cinza):([^\n]+?)\}\}/;

/** Menção a alguém: {{@id:Nome}}. O nome vai junto para aparecer mesmo sem a lista de pessoas. */
export const MARCA_MENCAO = /\{\{@([a-z0-9]{10,40}):([^\n{}]{1,80}?)\}\}/;

/** A marca de uma menção, com o nome limpo (sem chaves nem quebras, que quebrariam a marca). */
export function marcaDeMencao(id: string, nome: string): string {
  const limpo = nome.replace(/[{}\r\n]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'alguém';
  return `{{@${id}:${limpo}}}`;
}

/** Quem foi mencionado no texto (ids, sem repetir). */
export function mencionados(texto: string): string[] {
  return [...new Set([...texto.matchAll(new RegExp(MARCA_MENCAO.source, 'g'))].map((m) => m[1]))];
}

/* ── Leitura das marcas ────────────────────────────────────────────────── */

export type Trecho =
  | { t: 'texto'; v: string }
  | { t: 'codigo'; v: string }
  | { t: 'link'; href: string; filhos: Trecho[] }
  | { t: 'negrito' | 'italico' | 'tachado'; filhos: Trecho[] }
  | { t: 'cor'; cor: NomeCor; filhos: Trecho[] }
  | { t: 'mencao'; id: string; nome: string };

export type Bloco =
  | { t: 'paragrafo'; trechos: Trecho[] }
  | { t: 'lista'; itens: Trecho[][] }
  | { t: 'numerada'; inicio: number; itens: Trecho[][] }
  | { t: 'citacao'; trechos: Trecho[] }
  | { t: 'codigo'; v: string };

const EM_LINHA = new RegExp([
  '`([^`\\n]+)`', //                                              1 código
  '\\[([^\\]\\n]+)\\]\\((https?:\\/\\/[^\\s)]+)\\)', //           2 texto, 3 link
  '(?<![\\p{L}\\p{N}*])\\*(?=\\S)([^*\\n]*?\\S)\\*(?![\\p{L}\\p{N}*])', // 4 negrito
  '(?<![\\p{L}\\p{N}_])_(?=\\S)([^_\\n]*?\\S)_(?![\\p{L}\\p{N}_])', //   5 itálico
  '(?<![\\p{L}\\p{N}~])~(?=\\S)([^~\\n]*?\\S)~(?![\\p{L}\\p{N}~])', //   6 tachado
  '(https?:\\/\\/[^\\s<>"]*[^\\s<>".,;:!?)\\]\'"*_~`{}]|www\\.[^\\s<>"]*[^\\s<>".,;:!?)\\]\'"*_~`{}])', // 7 endereço solto
  MARCA_COR.source, //                                            8 cor, 9 texto
  MARCA_MENCAO.source, //                                         10 id, 11 nome
].join('|'), 'gu');

export function lerTrechos(texto: string): Trecho[] {
  const saida: Trecho[] = [];
  let ultimo = 0;
  for (const m of texto.matchAll(EM_LINHA)) {
    const i = m.index ?? 0;
    if (i > ultimo) saida.push({ t: 'texto', v: texto.slice(ultimo, i) });
    if (m[1] !== undefined) saida.push({ t: 'codigo', v: m[1] });
    else if (m[2] !== undefined) saida.push({ t: 'link', href: m[3], filhos: lerTrechos(m[2]) });
    else if (m[4] !== undefined) saida.push({ t: 'negrito', filhos: lerTrechos(m[4]) });
    else if (m[5] !== undefined) saida.push({ t: 'italico', filhos: lerTrechos(m[5]) });
    else if (m[6] !== undefined) saida.push({ t: 'tachado', filhos: lerTrechos(m[6]) });
    else if (m[7] !== undefined) {
      const href = m[7].startsWith('www.') ? `https://${m[7]}` : m[7];
      saida.push({ t: 'link', href, filhos: [{ t: 'texto', v: m[7] }] });
    } else if (m[8] !== undefined) saida.push({ t: 'cor', cor: m[8] as NomeCor, filhos: lerTrechos(m[9]) });
    else if (m[10] !== undefined) saida.push({ t: 'mencao', id: m[10], nome: m[11] });
    ultimo = i + m[0].length;
  }
  if (ultimo < texto.length) saida.push({ t: 'texto', v: texto.slice(ultimo) });
  return saida;
}

/** O texto inteiro em blocos (parágrafos, listas, citações, código). */
export function lerBlocos(texto: string): Bloco[] {
  const blocos: Bloco[] = [];
  // Blocos de código primeiro: dentro deles nada é interpretado.
  const partes = texto.split(/```\n?([\s\S]*?)\n?```/);
  partes.forEach((parte, i) => {
    if (i % 2 === 1) { blocos.push({ t: 'codigo', v: parte }); return; }
    let limpa = parte;
    if (i > 0) limpa = limpa.replace(/^\n/, '');
    if (i < partes.length - 1) limpa = limpa.replace(/\n$/, '');
    if (!limpa) return;
    let texto: string[] = [];
    let citacao: string[] = [];
    const fecharTexto = () => { if (texto.length) blocos.push({ t: 'paragrafo', trechos: lerTrechos(texto.join('\n')) }); texto = []; };
    const fecharCitacao = () => { if (citacao.length) blocos.push({ t: 'citacao', trechos: lerTrechos(citacao.join('\n')) }); citacao = []; };
    for (const linha of limpa.split('\n')) {
      const item = /^\s*[-•]\s+(.*)$/.exec(linha);
      const num = /^\s*(\d{1,4})[.)]\s+(.*)$/.exec(linha);
      const cit = /^>\s?(.*)$/.exec(linha);
      if (!cit) fecharCitacao();
      if (item || num || cit) fecharTexto();
      const fim = blocos[blocos.length - 1];
      if (item) {
        if (fim?.t === 'lista' && !texto.length) fim.itens.push(lerTrechos(item[1]));
        else blocos.push({ t: 'lista', itens: [lerTrechos(item[1])] });
      } else if (num) {
        if (fim?.t === 'numerada') fim.itens.push(lerTrechos(num[2]));
        else blocos.push({ t: 'numerada', inicio: Number(num[1]), itens: [lerTrechos(num[2])] });
      } else if (cit) {
        citacao.push(cit[1]);
      } else {
        texto.push(linha);
      }
    }
    fecharCitacao();
    fecharTexto();
  });
  return blocos;
}

/* ── Texto sem marcas (prévias, avisos, citações) ─────────────────────── */

function trechosEmTexto(trechos: Trecho[]): string {
  return trechos.map((t) => (t.t === 'mencao' ? `@${t.nome}` : 'v' in t ? t.v : trechosEmTexto(t.filhos))).join('');
}

export function semFormatacao(texto: string): string {
  return lerBlocos(texto).map((b) => {
    if (b.t === 'codigo') return b.v;
    if (b.t === 'lista' || b.t === 'numerada') return b.itens.map(trechosEmTexto).join('\n');
    return trechosEmTexto(b.trechos);
  }).join('\n');
}

/* ── HTML para o editor (tudo escapado; só as marcas viram tags) ──────── */

const escapar = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hexDaCor = (nome: string) => CORES_TEXTO.find((c) => c.nome === nome)?.hex ?? '';

function trechosEmHtml(trechos: Trecho[]): string {
  return trechos.map((t) => {
    switch (t.t) {
      case 'texto': return escapar(t.v).replace(/\n/g, '<br>');
      case 'codigo': return `<code>${escapar(t.v)}</code>`;
      case 'link': return `<a href="${escapar(t.href)}">${trechosEmHtml(t.filhos)}</a>`;
      case 'negrito': return `<b>${trechosEmHtml(t.filhos)}</b>`;
      case 'italico': return `<i>${trechosEmHtml(t.filhos)}</i>`;
      case 'tachado': return `<s>${trechosEmHtml(t.filhos)}</s>`;
      case 'cor': return `<span style="color: ${hexDaCor(t.cor)}">${trechosEmHtml(t.filhos)}</span>`;
      case 'mencao': return htmlDeMencao(t.id, t.nome);
    }
  }).join('');
}

/** A menção dentro do editor: um bloquinho só (apaga inteiro, não dá para editar o nome por dentro). */
export function htmlDeMencao(id: string, nome: string): string {
  return `<span class="mencao-editor" contenteditable="false" data-mencao="${escapar(id)}" data-nome="${escapar(nome)}">@${escapar(nome)}</span>`;
}

/** O texto com marcas, como HTML para o editor (para editar uma mensagem já enviada). */
export function marcasParaHtml(texto: string): string {
  const blocos = lerBlocos(texto);
  return blocos.map((b, i) => {
    const depois = i < blocos.length - 1 && (b.t === 'paragrafo') ? '<br>' : '';
    switch (b.t) {
      case 'paragrafo': return trechosEmHtml(b.trechos) + depois;
      case 'citacao': return `<blockquote>${trechosEmHtml(b.trechos)}</blockquote>`;
      case 'codigo': return `<pre>${escapar(b.v)}</pre>`;
      case 'lista': return `<ul>${b.itens.map((x) => `<li>${trechosEmHtml(x)}</li>`).join('')}</ul>`;
      case 'numerada': return `<ol${b.inicio !== 1 ? ` start="${b.inicio}"` : ''}>${b.itens.map((x) => `<li>${trechosEmHtml(x)}</li>`).join('')}</ol>`;
    }
  }).join('');
}

/* ── Do editor para as marcas ──────────────────────────────────────────── */

/** Espaço que o navegador põe no editor (vira espaço comum) e o separador invisível (sai). */
const ESPACO_DURO = String.fromCharCode(0xa0);
const ESPACO_ZERO = String.fromCharCode(0x200b);

type Estilo = { b?: boolean; i?: boolean; s?: boolean; code?: boolean; cor?: NomeCor; href?: string; mencao?: boolean };
type Pedaco = { v: string; e: Estilo };
type Linha = { prefixo: string; pedacos: Pedaco[]; bruta?: boolean };

/** A cor do editor (rgb/hex) para o nome da paleta; outra cor qualquer é ignorada. */
function nomeDaCor(css: string): NomeCor | undefined {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(css);
  const hex = m
    ? `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`
    : css.trim().toLowerCase();
  return CORES_TEXTO.find((c) => c.hex === hex)?.nome;
}

const mesmoEstilo = (a: Estilo, b: Estilo) =>
  !!a.b === !!b.b && !!a.i === !!b.i && !!a.s === !!b.s && !!a.code === !!b.code && a.cor === b.cor && a.href === b.href
  && !a.mencao && !b.mencao;

function pedacosEmMarcas(pedacos: Pedaco[]): string {
  // Junta pedaços vizinhos com o mesmo estilo (senão sairia *neg**rito*).
  const juntos: Pedaco[] = [];
  for (const p of pedacos) {
    const ult = juntos[juntos.length - 1];
    if (ult && mesmoEstilo(ult.e, p.e)) ult.v += p.v; else juntos.push({ v: p.v, e: { ...p.e } });
  }
  return juntos.map(({ v, e }) => {
    if (!v) return '';
    // A menção já é a marca pronta e fica de fora das outras.
    if (e.mencao) return v;
    // Espaços nas pontas ficam fora das marcas (senão a formatação não pega).
    const ini = v.match(/^\s*/)![0];
    const fim = v.slice(ini.length).match(/\s*$/)![0];
    let meio = v.slice(ini.length, v.length - fim.length);
    if (!meio) return v;
    if (e.code) meio = `\`${meio.replace(/`/g, "'")}\``;
    else {
      if (e.s) meio = `~${meio}~`;
      if (e.i) meio = `_${meio}_`;
      if (e.b) meio = `*${meio}*`;
    }
    if (e.href) meio = meio === e.href || `https://${meio}` === e.href ? meio : `[${meio}](${e.href})`;
    if (e.cor) meio = `{{${e.cor}:${meio}}}`;
    return ini + meio + fim;
  }).join('');
}

/**
 * Lê o conteúdo do editor (o HTML que o navegador monta ao formatar) e devolve
 * o texto com marcas. Só o que o chat conhece vira marca; o resto vira texto.
 */
export function editorParaMarcas(raiz: HTMLElement): string {
  const linhas: Linha[] = [];
  let atual: Linha | null = null;
  const novaLinha = (prefixo = '', bruta = false) => { atual = { prefixo, pedacos: [], bruta }; linhas.push(atual); return atual; };
  const linhaAtual = () => atual ?? novaLinha();

  const ehBloco = (n: Node) => n instanceof HTMLElement && /^(DIV|P|UL|OL|LI|BLOCKQUOTE|PRE|H[1-6])$/.test(n.tagName);

  function emLinha(no: Node, e: Estilo, prefixo: string) {
    if (no.nodeType === Node.TEXT_NODE) {
      let v = (no.textContent ?? '').split(ESPACO_DURO).join(' ').split(ESPACO_ZERO).join('');
      // Com white-space: pre-wrap, o navegador quebra a linha com "\n" no próprio texto.
      // Logo antes de uma lista/citação/código, essa quebra já é a do bloco.
      if (no.nextSibling && ehBloco(no.nextSibling)) v = v.replace(/\n$/, '');
      v.split('\n').forEach((parte, j) => {
        if (j > 0) novaLinha(prefixo.startsWith('>') ? '> ' : '');
        if (parte) linhaAtual().pedacos.push({ v: parte, e });
      });
      return;
    }
    if (!(no instanceof HTMLElement)) return;
    const tag = no.tagName;
    if (no.dataset.mencao) {
      linhaAtual().pedacos.push({ v: marcaDeMencao(no.dataset.mencao, no.dataset.nome ?? no.textContent?.replace(/^@/, '') ?? ''), e: { mencao: true } });
      return;
    }
    if (tag === 'BR') {
      // O <br> no fim de um bloco é só o "segura-lugar" do navegador.
      const ultimoDoBloco = !no.nextSibling && no.parentElement !== raiz && ehBloco(no.parentElement!);
      // Logo antes de uma lista/citação/código, a quebra já é a do próprio bloco.
      const antesDeBloco = Boolean(no.nextSibling && ehBloco(no.nextSibling));
      if (!ultimoDoBloco && !antesDeBloco) novaLinha(prefixo.startsWith('>') ? '> ' : '');
      return;
    }
    if (tag === 'PRE') {
      novaLinha('', true).pedacos.push({ v: '```', e: {} });
      for (const l of (no.textContent ?? '').replace(/\n$/, '').split('\n')) novaLinha('', true).pedacos.push({ v: l, e: {} });
      novaLinha('', true).pedacos.push({ v: '```', e: {} });
      atual = null;
      return;
    }
    if (tag === 'UL' || tag === 'OL') {
      let n = Number(no.getAttribute('start')) || 1;
      for (const li of Array.from(no.children)) {
        if (li.tagName !== 'LI') continue;
        novaLinha(tag === 'UL' ? '- ' : `${n++}. `);
        li.childNodes.forEach((c) => emLinha(c, e, prefixo));
      }
      atual = null;
      return;
    }
    if (tag === 'BLOCKQUOTE') {
      novaLinha('> ');
      no.childNodes.forEach((c) => emLinha(c, e, '> '));
      atual = null;
      return;
    }
    const estilo: Estilo = { ...e };
    const css = no.style;
    if (tag === 'B' || tag === 'STRONG' || Number(css.fontWeight) >= 600 || css.fontWeight === 'bold') estilo.b = true;
    if (tag === 'I' || tag === 'EM' || css.fontStyle === 'italic') estilo.i = true;
    if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL' || css.textDecoration.includes('line-through')) estilo.s = true;
    if (tag === 'CODE') estilo.code = true;
    if (tag === 'A') {
      const href = no.getAttribute('href') ?? '';
      if (/^https?:\/\//i.test(href)) estilo.href = href;
    }
    const cor = css.color || (tag === 'FONT' ? no.getAttribute('color') ?? '' : '');
    if (cor) { const nome = nomeDaCor(cor); if (nome) estilo.cor = nome; }
    const bloco = ehBloco(no);
    if (bloco && atual && atual.pedacos.length) novaLinha(prefixo);
    no.childNodes.forEach((c) => emLinha(c, estilo, prefixo));
    if (bloco) atual = null;
  }

  raiz.childNodes.forEach((c) => emLinha(c, {}, ''));
  return linhas
    .map((l) => (l.bruta ? l.pedacos.map((p) => p.v).join('') : l.prefixo + pedacosEmMarcas(l.pedacos)))
    .join('\n')
    .replace(/\n+$/, '')
    .replace(/^\n+/, '');
}
