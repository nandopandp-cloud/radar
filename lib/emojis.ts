/**
 * Os emojis do Radar (campo de escrever e reações), sem biblioteca externa:
 * o emoji é texto comum. Cada um leva palavras em português para a busca —
 * "joia", "obrigado", "prazo", "café"… —, que é o que faz a lista ser útil.
 */

export type Emoji = { e: string; p: string };
export type GrupoEmoji = { id: string; nome: string; icone: string; emojis: Emoji[] };

const g = (lista: [string, string][]): Emoji[] => lista.map(([e, p]) => ({ e, p }));

export const GRUPOS_EMOJI: GrupoEmoji[] = [
  {
    id: 'rostos', nome: 'Rostos', icone: '😀', emojis: g([
      ['😀', 'sorriso feliz alegre'], ['😃', 'sorriso feliz alegre'], ['😄', 'sorriso risada feliz'],
      ['😁', 'sorriso dentes feliz'], ['😆', 'risada rindo'], ['😅', 'suor alivio ufa rindo'],
      ['😂', 'chorando de rir risada kkk'], ['🤣', 'rolando de rir risada kkk'], ['🥲', 'sorriso lagrima emocionado'],
      ['😊', 'sorriso timido feliz corado'], ['🙂', 'sorriso leve'], ['🙃', 'de cabeca para baixo ironia'],
      ['😉', 'piscadinha piscar'], ['😌', 'aliviado tranquilo calmo'], ['😍', 'apaixonado amei olhos coracao'],
      ['🥰', 'apaixonado coracoes amor'], ['😘', 'beijo'], ['😋', 'gostoso delicia lingua'],
      ['😜', 'brincadeira piscar lingua'], ['🤪', 'maluco doido'], ['😎', 'oculos escuros legal maneiro'],
      ['🤩', 'estrelas incrivel uau'], ['🥳', 'festa comemorar aniversario'], ['🤗', 'abraco'],
      ['🤭', 'ops risadinha mao na boca'], ['🫢', 'surpresa mao na boca'], ['🤫', 'silencio segredo psiu'],
      ['🤔', 'pensando hmm duvida'], ['🫡', 'continencia sim senhor entendido'], ['🤨', 'desconfiado sobrancelha'],
      ['😐', 'neutro serio sem expressao'], ['😑', 'sem expressao tedio'], ['😶', 'sem palavras calado'],
      ['🙄', 'revirar olhos aff'], ['😏', 'malicioso sorrisinho'], ['😬', 'constrangido tenso eita'],
      ['😮‍💨', 'suspiro alivio cansado'], ['🤥', 'mentira'], ['😴', 'dormindo sono'], ['🥱', 'bocejo sono cansado'],
      ['😪', 'sonolento'], ['🤤', 'babando'], ['😷', 'mascara doente'], ['🤒', 'febre doente'],
      ['🤧', 'espirro gripe resfriado'], ['🥵', 'calor quente'], ['🥶', 'frio gelado'], ['😵‍💫', 'tonto confuso'],
      ['🤯', 'cabeca explodindo chocado mente explodida'], ['🤠', 'cowboy'], ['🤓', 'nerd oculos estudioso'],
      ['🧐', 'monoculo analisando investigando'], ['😕', 'confuso'], ['😟', 'preocupado'], ['🙁', 'triste'],
      ['😮', 'surpreso boca aberta'], ['😯', 'espantado'], ['😲', 'chocado espanto'], ['😳', 'envergonhado corado'],
      ['🥺', 'por favor olhinhos pidao'], ['🥹', 'emocionado segurando choro'], ['😢', 'triste lagrima'],
      ['😭', 'chorando muito'], ['😱', 'grito medo susto'], ['😖', 'frustrado'], ['😣', 'perseverante esforco'],
      ['😞', 'desapontado decepcionado'], ['😓', 'suor frio cansado'], ['😩', 'exausto cansado'],
      ['😫', 'cansado exausto'], ['😤', 'bufando determinado bravo'], ['😠', 'bravo irritado'],
      ['😡', 'furioso raiva'], ['🤬', 'xingando palavrao'], ['😈', 'diabinho travesso'], ['💀', 'caveira morri de rir'],
      ['💩', 'coco'], ['🤡', 'palhaco'], ['👻', 'fantasma'], ['🤖', 'robo automacao'], ['😇', 'anjo inocente'],
      ['🫠', 'derretendo calor vergonha'], ['🫣', 'espiando medo vergonha'],
    ]),
  },
  {
    id: 'gestos', nome: 'Gestos', icone: '👍', emojis: g([
      ['👍', 'joia positivo ok curtir sim beleza'], ['👎', 'negativo nao descurtir'], ['👏', 'palmas parabens aplausos'],
      ['🙌', 'maos para cima viva aleluia'], ['🫶', 'coracao com as maos carinho'], ['🙏', 'obrigado por favor rezar gratidao'],
      ['🤝', 'aperto de mao acordo negocio fechado parceria'], ['👋', 'tchau oi aceno ola'], ['✌️', 'paz vitoria dois'],
      ['🤞', 'dedos cruzados sorte torcendo'], ['🤟', 'te amo rock'], ['🤘', 'rock'], ['👌', 'ok perfeito certo'],
      ['🤌', 'italiano perfeito'], ['🤏', 'pouquinho pequeno'], ['🤙', 'me liga tranquilo'], ['💪', 'forca forte musculo bora'],
      ['🦾', 'braco robotico forca'], ['👀', 'olhos olhando vendo de olho'], ['🧠', 'cerebro ideia inteligente'],
      ['☝️', 'atencao um momento'], ['👆', 'acima para cima'], ['👇', 'abaixo para baixo'], ['👉', 'direita apontar'],
      ['👈', 'esquerda apontar'], ['✋', 'pare mao espera'], ['🤚', 'mao levantada'], ['🖐️', 'mao aberta cinco'],
      ['✍️', 'escrevendo anotando'], ['🫵', 'voce apontando'], ['👊', 'soco punho'], ['✊', 'punho forca luta'],
      ['🤛', 'soquinho'], ['🤜', 'soquinho'], ['🤦', 'facepalm vergonha alheia'], ['🤷', 'nao sei sei la'],
      ['🙋', 'eu levantando a mao'], ['🙆', 'ok tudo certo'], ['🙅', 'nao proibido'], ['💁', 'informacao'],
      ['🙇', 'reverencia desculpas'], ['🧑‍💻', 'programador computador trabalhando'], ['🧑‍💼', 'executivo escritorio trabalho'],
      ['👨‍👩‍👧', 'familia'], ['👥', 'pessoas equipe time grupo'], ['🗣️', 'falando avisando'],
    ]),
  },
  {
    id: 'simbolos', nome: 'Símbolos', icone: '❤️', emojis: g([
      ['❤️', 'coracao amor amei vermelho'], ['🧡', 'coracao laranja'], ['💛', 'coracao amarelo'], ['💚', 'coracao verde'],
      ['💙', 'coracao azul'], ['💜', 'coracao roxo'], ['🖤', 'coracao preto'], ['🤍', 'coracao branco'],
      ['🤎', 'coracao marrom'], ['💔', 'coracao partido triste'], ['❤️‍🔥', 'coracao em chamas paixao'], ['💕', 'coracoes amor'],
      ['💖', 'coracao brilhante'], ['💯', 'cem perfeito nota maxima'], ['🔥', 'fogo top incrivel'], ['✨', 'brilho magia novo'],
      ['⭐', 'estrela favorito destaque'], ['🌟', 'estrela brilhante'], ['💡', 'ideia lampada'], ['⚡', 'raio rapido energia'],
      ['💥', 'explosao impacto'], ['💫', 'tonto estrela'], ['💬', 'balao fala mensagem conversa'], ['💭', 'pensamento'],
      ['✅', 'feito concluido certo ok check'], ['☑️', 'marcado concluido'], ['✔️', 'certo check'], ['❌', 'errado nao x cancelado'],
      ['❎', 'x negado'], ['⚠️', 'atencao alerta cuidado aviso'], ['❗', 'exclamacao importante'], ['❓', 'pergunta duvida'],
      ['‼️', 'urgente importante'], ['⁉️', 'surpresa pergunta'], ['🚫', 'proibido bloqueado'], ['⛔', 'parar proibido'],
      ['🟢', 'verde ok online'], ['🟡', 'amarelo atencao'], ['🟠', 'laranja'], ['🔴', 'vermelho urgente gravando'],
      ['🔵', 'azul'], ['🟣', 'roxo'], ['⚪', 'branco'], ['⚫', 'preto'], ['🔺', 'subindo alta'], ['🔻', 'descendo baixa'],
      ['⬆️', 'cima subir'], ['⬇️', 'baixo descer'], ['➡️', 'direita proximo'], ['⬅️', 'esquerda voltar'],
      ['🔄', 'atualizar repetir de novo'], ['🔁', 'repetir recorrente'], ['➕', 'mais somar adicionar'], ['➖', 'menos subtrair'],
      ['✖️', 'vezes multiplicar'], ['➗', 'dividir'], ['🟰', 'igual'], ['💲', 'dinheiro cifrao'], ['🆗', 'ok'],
      ['🆕', 'novo'], ['🆘', 'socorro ajuda'], ['🔔', 'sino aviso notificacao'], ['🔕', 'silencio sem notificacao'],
      ['📢', 'anuncio aviso megafone'], ['🏁', 'chegada final terminou'], ['🚩', 'bandeira alerta'], ['🇧🇷', 'brasil bandeira'],
    ]),
  },
  {
    id: 'trabalho', nome: 'Trabalho', icone: '💼', emojis: g([
      ['💼', 'maleta trabalho negocio'], ['📄', 'documento pagina arquivo'], ['📑', 'documentos abas'], ['📃', 'pagina documento'],
      ['📊', 'grafico barras relatorio'], ['📈', 'grafico alta crescimento lucro'], ['📉', 'grafico queda baixa prejuizo'],
      ['🗂️', 'pastas organizacao'], ['📁', 'pasta arquivo'], ['📂', 'pasta aberta'], ['🗃️', 'arquivo caixa'],
      ['🗄️', 'arquivo gaveta'], ['📋', 'prancheta lista checklist'], ['📌', 'alfinete fixar importante'], ['📍', 'local alfinete'],
      ['📎', 'clipe anexo'], ['🖇️', 'clipes'], ['✂️', 'tesoura cortar'], ['📝', 'anotacao nota escrever'],
      ['✏️', 'lapis editar'], ['🖊️', 'caneta'], ['🖋️', 'caneta tinteiro assinatura'], ['📅', 'calendario data agenda prazo'],
      ['📆', 'calendario data'], ['🗓️', 'agenda calendario'], ['⏰', 'despertador horario prazo'], ['⏱️', 'cronometro tempo'],
      ['⏳', 'ampulheta esperando aguardando'], ['⌛', 'tempo acabou prazo'], ['🕐', 'relogio hora'], ['💻', 'computador notebook'],
      ['🖥️', 'computador monitor'], ['⌨️', 'teclado digitando'], ['🖱️', 'mouse'], ['🖨️', 'impressora imprimir'],
      ['📱', 'celular telefone'], ['☎️', 'telefone ligar'], ['📞', 'telefone ligacao chamada'], ['📠', 'fax'],
      ['📧', 'email e-mail'], ['📨', 'email recebido'], ['📩', 'email envelope'], ['📤', 'enviado caixa de saida'],
      ['📥', 'recebido caixa de entrada'], ['📦', 'pacote caixa entrega'], ['✉️', 'carta envelope'], ['🧾', 'recibo nota fiscal comprovante'],
      ['💰', 'dinheiro saco grana'], ['💵', 'dinheiro dolar nota'], ['💸', 'dinheiro voando gasto'], ['💳', 'cartao credito pagamento'],
      ['🪙', 'moeda'], ['🏦', 'banco'], ['🧮', 'abaco calculo contabilidade'], ['🔍', 'lupa buscar procurar analisar'],
      ['🔎', 'lupa pesquisa'], ['🔒', 'cadeado seguro bloqueado'], ['🔓', 'cadeado aberto liberado'], ['🔑', 'chave senha acesso'],
      ['🗝️', 'chave antiga'], ['🔐', 'seguranca senha'], ['🏢', 'escritorio predio empresa'], ['🏛️', 'governo prefeitura receita'],
      ['⚖️', 'balanca justica juridico'], ['📚', 'livros estudo'], ['📖', 'livro aberto leitura'], ['🗞️', 'jornal noticia'],
      ['🛠️', 'ferramentas ajuste conserto'], ['🔧', 'chave inglesa ajuste'], ['⚙️', 'engrenagem configuracao'], ['🧩', 'quebra-cabeca peca'],
      ['🎯', 'alvo meta objetivo foco'], ['🚀', 'foguete lancamento rapido decolar'], ['🏆', 'trofeu vitoria campeao'], ['🥇', 'medalha primeiro lugar'],
      ['🎖️', 'medalha honra'], ['🗳️', 'votacao urna'], ['🧷', 'alfinete'],
    ]),
  },
  {
    id: 'celebracao', nome: 'Celebração', icone: '🎉', emojis: g([
      ['🎉', 'festa comemorar parabens tada'], ['🎊', 'confete festa'], ['🥂', 'brinde comemorar'], ['🍾', 'champanhe comemorar'],
      ['🎂', 'bolo aniversario'], ['🍰', 'bolo fatia doce'], ['🧁', 'cupcake'], ['🎁', 'presente'], ['🎈', 'balao festa'],
      ['🎆', 'fogos de artificio'], ['🎇', 'fogos estrelinha'], ['🪅', 'pinata'], ['🎄', 'natal arvore'], ['🎅', 'papai noel natal'],
      ['🎃', 'halloween abobora'], ['🐣', 'pascoa'], ['💐', 'buque flores'], ['🌹', 'rosa flor'],
      ['⚽', 'futebol bola'], ['🏀', 'basquete'], ['🎾', 'tenis'], ['🏐', 'volei'], ['🏃', 'correndo pressa'],
      ['🚴', 'bicicleta'], ['🏋️', 'academia musculacao'], ['🧘', 'meditacao calma yoga'], ['🎮', 'videogame jogo'],
      ['🎲', 'dado sorte'], ['🎵', 'musica nota'], ['🎶', 'musica'], ['🎧', 'fone musica'], ['🎤', 'microfone'],
      ['🎬', 'filme cinema acao'], ['📸', 'foto camera'], ['🎨', 'arte pintura criativo'],
    ]),
  },
  {
    id: 'comida', nome: 'Comida', icone: '☕', emojis: g([
      ['☕', 'cafe pausa xicara'], ['🍵', 'cha'], ['🧉', 'chimarrao mate'], ['🥤', 'refrigerante copo'], ['🧃', 'suco caixinha'],
      ['🍺', 'cerveja chopp happy hour'], ['🍻', 'brinde cerveja'], ['🍷', 'vinho'], ['🍹', 'drink'], ['💧', 'agua gota'],
      ['🍕', 'pizza'], ['🍔', 'hamburguer lanche'], ['🍟', 'batata frita'], ['🌭', 'cachorro quente'], ['🥪', 'sanduiche'],
      ['🌮', 'taco'], ['🍝', 'macarrao massa'], ['🍣', 'sushi japones'], ['🍱', 'marmita bento'], ['🍲', 'sopa'],
      ['🥗', 'salada'], ['🍿', 'pipoca'], ['🥐', 'croissant'], ['🍞', 'pao'], ['🧀', 'queijo'], ['🥚', 'ovo'],
      ['🍩', 'rosquinha donut'], ['🍪', 'biscoito cookie'], ['🍫', 'chocolate'], ['🍬', 'bala doce'], ['🍦', 'sorvete'],
      ['🍎', 'maca'], ['🍌', 'banana'], ['🍉', 'melancia'], ['🍓', 'morango'], ['🍇', 'uva'], ['🍍', 'abacaxi'],
      ['🥑', 'abacate'], ['🌶️', 'pimenta'], ['🍋', 'limao'],
    ]),
  },
  {
    id: 'natureza', nome: 'Natureza', icone: '🌿', emojis: g([
      ['☀️', 'sol dia ensolarado'], ['🌤️', 'sol entre nuvens'], ['⛅', 'nublado'], ['🌧️', 'chuva'], ['⛈️', 'tempestade'],
      ['❄️', 'neve frio'], ['🌈', 'arco-iris'], ['🌙', 'lua noite'], ['🌍', 'mundo terra planeta'],
      ['🌱', 'muda planta crescimento'], ['🌿', 'folha planta'], ['🍀', 'trevo sorte'], ['🌳', 'arvore'], ['🌵', 'cacto'],
      ['🌻', 'girassol flor'], ['🌸', 'flor cerejeira'], ['🍂', 'folhas outono'], ['🌊', 'onda mar'], ['🔆', 'brilho'],
      ['🐶', 'cachorro'], ['🐱', 'gato'], ['🐭', 'rato'], ['🐰', 'coelho'], ['🦊', 'raposa'], ['🐻', 'urso'],
      ['🐼', 'panda'], ['🐨', 'coala'], ['🐯', 'tigre'], ['🦁', 'leao'], ['🐮', 'vaca'], ['🐷', 'porco'],
      ['🐸', 'sapo'], ['🐵', 'macaco'], ['🙈', 'macaco nao vejo vergonha'], ['🙉', 'macaco nao ouco'], ['🙊', 'macaco nao falo segredo'],
      ['🐔', 'galinha'], ['🐧', 'pinguim'], ['🦉', 'coruja'], ['🦋', 'borboleta'], ['🐝', 'abelha trabalho'],
      ['🐢', 'tartaruga devagar lento'], ['🐌', 'lesma devagar lento'], ['🦄', 'unicornio'], ['🐳', 'baleia'],
      ['🐟', 'peixe'], ['🦈', 'tubarao'],
    ]),
  },
  {
    id: 'viagem', nome: 'Viagem', icone: '✈️', emojis: g([
      ['✈️', 'aviao viagem voo'], ['🚗', 'carro'], ['🚕', 'taxi'], ['🚌', 'onibus'], ['🚇', 'metro'], ['🚲', 'bicicleta'],
      ['🛵', 'moto entrega'], ['🚚', 'caminhao entrega frete'], ['⛽', 'combustivel posto'], ['🚦', 'semaforo'],
      ['🚧', 'obra em construcao'], ['🏠', 'casa lar'], ['🏡', 'casa'], ['🏖️', 'praia ferias'], ['🏝️', 'ilha ferias'],
      ['⛰️', 'montanha'], ['🗺️', 'mapa'], ['🧳', 'mala viagem'], ['🏨', 'hotel'], ['⏲️', 'temporizador'],
    ]),
  },
];

/** Tira acentos e caixa, para a busca ("cafe" acha "café"). */
export const normalizarBusca = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Busca pelas palavras: todas as digitadas precisam aparecer (no começo de alguma palavra). */
export function buscarEmojis(termo: string, limite = 80): string[] {
  const partes = normalizarBusca(termo).split(/\s+/).filter(Boolean);
  if (partes.length === 0) return [];
  const vistos = new Set<string>();
  const achados: string[] = [];
  for (const grupo of GRUPOS_EMOJI) {
    for (const { e, p } of grupo.emojis) {
      if (vistos.has(e)) continue;
      const palavras = p.split(' ');
      if (partes.every((q) => palavras.some((w) => w.startsWith(q)))) {
        vistos.add(e);
        achados.push(e);
        if (achados.length >= limite) return achados;
      }
    }
  }
  return achados;
}

/** Nome curto para leitores de tela e dicas ("joia", "café"…). */
export function nomeDoEmoji(emoji: string): string {
  for (const gr of GRUPOS_EMOJI) {
    const achado = gr.emojis.find((x) => x.e === emoji);
    if (achado) return achado.p.split(' ')[0];
  }
  return 'Reação';
}

/* ── Recentes (por navegador) ──────────────────────────────────────────── */

const CHAVE_RECENTES = 'radar:chat-emojis-recentes';
const MAXIMO_RECENTES = 24;

export function lerEmojisRecentes(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE_RECENTES) ?? '[]');
    return Array.isArray(v) ? v.filter((e): e is string => typeof e === 'string').slice(0, MAXIMO_RECENTES) : [];
  } catch { return []; }
}

export function lembrarEmoji(emoji: string): string[] {
  const nova = [emoji, ...lerEmojisRecentes().filter((e) => e !== emoji)].slice(0, MAXIMO_RECENTES);
  try { localStorage.setItem(CHAVE_RECENTES, JSON.stringify(nova)); } catch { /* sem armazenamento */ }
  return nova;
}
