/**
 * Radar VPN — as categorias de sites que um perfil pode bloquear.
 *
 * Cada categoria junta listas públicas, que o agente baixa direto da fonte
 * uma vez por dia (nada passa pelo banco), e uma lista brasileira nossa,
 * porque as listas internacionais conhecem pouco os sites daqui:
 *   - UT1 (Universidade de Toulouse), CC BY-SA 4.0 — https://dsi.ut-capitole.fr/blacklists/
 *   - HaGeZi DNS Blocklists, GPL-3.0 — https://github.com/hagezi/dns-blocklists
 *
 * O bloqueio vale para o domínio e todos os subdomínios. Uma regra do André
 * ("liberar valor.globo.com") vence a categoria, e a mais específica vence.
 */

export type FonteLista =
  /** Pacote .tar.gz da UT1; o agente lê o arquivo `<nome>/domains` de dentro dele. */
  | { tipo: 'ut1'; nome: string }
  /** Lista da HaGeZi (um domínio por linha, comentários com #). */
  | { tipo: 'hagezi'; nome: string };

export type CategoriaVpn = {
  id: string;
  nome: string;
  descricao: string;
  /** Emoji que aparece no painel e na página de bloqueio. */
  icone: string;
  fontes: FonteLista[];
  /** Os sites brasileiros (e os grandes que as listas às vezes esquecem). */
  brasil: string[];
};

export const CATEGORIAS_VPN: CategoriaVpn[] = [
  {
    id: 'streaming', nome: 'Streaming e vídeo', icone: '🎬',
    descricao: 'Netflix, Max, Prime Video, Disney+, Globoplay, YouTube, Twitch, Spotify…',
    fontes: [{ tipo: 'ut1', nome: 'audio-video' }, { tipo: 'ut1', nome: 'radio' }],
    brasil: [
      'netflix.com', 'netflix.net', 'nflxvideo.net', 'nflximg.net', 'nflxext.com', 'nflxso.net',
      'primevideo.com', 'aiv-cdn.net', 'aiv-delivery.net', 'max.com', 'hbomax.com', 'hbo.com', 'hbogo.com',
      'disneyplus.com', 'disney-plus.net', 'bamgrid.com', 'dssott.com', 'starplus.com',
      'globoplay.globo.com', 'globoplay.com', 'paramountplus.com', 'crunchyroll.com', 'mubi.com',
      'youtube.com', 'youtu.be', 'youtube-nocookie.com', 'youtubekids.com', 'ytimg.com',
      'twitch.tv', 'ttvnw.net', 'kick.com', 'spotify.com', 'scdn.co', 'deezer.com', 'tidal.com',
      'pluto.tv', 'vix.com', 'looke.com.br', 'telecineplay.com.br', 'dailymotion.com', 'vimeo.com',
      'soundcloud.com', 'tv.apple.com', 'music.apple.com', 'claromusica.com', 'premiere.globo.com',
      'sbtvideos.com.br', 'playplus.com', 'univervideo.com',
    ],
  },
  {
    id: 'noticias', nome: 'Notícias e portais', icone: '📰',
    descricao: 'G1, UOL, Folha, Estadão, Terra, R7, Metrópoles… (as fontes de trabalho ficam liberadas)',
    fontes: [{ tipo: 'ut1', nome: 'press' }],
    brasil: [
      'globo.com', 'g1.globo.com', 'oglobo.globo.com', 'extra.globo.com', 'uol.com.br', 'folha.uol.com.br',
      'estadao.com.br', 'terra.com.br', 'r7.com', 'ig.com.br', 'metropoles.com', 'cnnbrasil.com.br',
      'band.uol.com.br', 'sbt.com.br', 'cartacapital.com.br', 'veja.abril.com.br', 'istoe.com.br',
      'poder360.com.br', 'correiobraziliense.com.br', 'em.com.br', 'gazetadopovo.com.br', 'jovempan.com.br',
      'revistaoeste.com', 'brasil247.com', 'otempo.com.br', 'opovo.com.br', 'bbc.com', 'msn.com',
      'noticiasaominuto.com.br', 'diariodocentrodomundo.com.br', 'infomoney.com.br', 'exame.com',
      'tecmundo.com.br', 'olhardigital.com.br', 'catracalivre.com.br',
    ],
  },
  {
    id: 'fofoca', nome: 'Famosos e fofoca', icone: '💅',
    descricao: 'Gshow, Quem, Purepeople, Hugo Gloss, Notícias da TV…',
    fontes: [{ tipo: 'ut1', nome: 'celebrity' }],
    brasil: [
      'gshow.globo.com', 'quem.globo.com', 'ego.globo.com', 'purepeople.com.br', 'ofuxico.com.br',
      'contigo.com.br', 'contigo.uol.com.br', 'caras.uol.com.br', 'hugogloss.uol.com.br',
      'noticiasdatv.uol.com.br', 'otvfoco.com.br', 'areavip.com.br', 'portalleodias.com', 'tvefamosos.uol.com.br',
      'naticias.com.br', 'mais.uol.com.br', 'notadez.com.br', 'fofocasdosfamosos.com.br',
    ],
  },
  {
    id: 'games', nome: 'Jogos', icone: '🎮',
    descricao: 'Steam, Epic, Roblox, jogos online…',
    fontes: [{ tipo: 'ut1', nome: 'games' }],
    brasil: [
      'steampowered.com', 'steamcommunity.com', 'epicgames.com', 'roblox.com', 'rbxcdn.com', 'minecraft.net',
      'ea.com', 'playstation.com', 'xbox.com', 'riotgames.com', 'leagueoflegends.com', 'garena.com',
      'poki.com', 'poki.com.br', 'friv.com', 'jogos360.com.br', 'clickjogos.com.br', 'miniclip.com',
      'chess.com', 'lichess.org', 'coolmathgames.com', 'crazygames.com', 'gamejolt.com', 'itch.io',
      'jogosdemeninas.com.br', 'gartic.io', 'gartic.com.br', 'jogos.uol.com.br',
    ],
  },
  {
    id: 'redes_sociais', nome: 'Redes sociais e mensagens', icone: '💬',
    descricao: 'Instagram, Facebook, TikTok, X, WhatsApp Web, Telegram, LinkedIn…',
    fontes: [{ tipo: 'ut1', nome: 'social_networks' }, { tipo: 'ut1', nome: 'chat' }, { tipo: 'hagezi', nome: 'social-onlydomains' }],
    brasil: [
      'facebook.com', 'fb.com', 'fbcdn.net', 'messenger.com', 'instagram.com', 'cdninstagram.com',
      'tiktok.com', 'tiktokcdn.com', 'tiktokv.com', 'twitter.com', 'x.com', 'twimg.com', 'threads.net',
      'threads.com', 'kwai.com', 'kwai.net', 'pinterest.com', 'pinterest.com.br', 'reddit.com', 'redd.it',
      'snapchat.com', 'tumblr.com', 'discord.com', 'discord.gg', 'discordapp.com', 'telegram.org',
      't.me', 'whatsapp.com', 'whatsapp.net', 'wa.me', 'linkedin.com', 'bsky.app', 'quora.com',
    ],
  },
  {
    id: 'apostas', nome: 'Apostas e jogos de azar', icone: '🎰',
    descricao: 'Bets, cassinos online, Blaze, loterias…',
    fontes: [{ tipo: 'ut1', nome: 'gambling' }, { tipo: 'hagezi', nome: 'gambling.medium-onlydomains' }],
    brasil: [
      'bet.br', 'bet365.com', 'betano.com', 'sportingbet.com', 'blaze.com', 'estrelabet.com', 'pixbet.com',
      'novibet.com.br', 'betnacional.com', 'kto.com', 'f12.bet', 'superbet.com', 'betfair.com', 'galera.bet',
      'esportesdasorte.com', 'vaidebet.com', 'betsson.com', 'stake.com', 'parimatch.com', 'tigrinho.com',
    ],
  },
  {
    id: 'esportes', nome: 'Esportes', icone: '⚽',
    descricao: 'ge, ESPN, Lance, placares ao vivo…',
    fontes: [{ tipo: 'ut1', nome: 'sports' }],
    brasil: [
      'ge.globo.com', 'globoesporte.globo.com', 'espn.com.br', 'espn.com', 'lance.com.br', 'placar.abril.com.br',
      'sofascore.com', 'flashscore.com', 'flashscore.com.br', 'onefootball.com', 'cbf.com.br', 'dazn.com',
      'nba.com', 'fifa.com', 'futebolinterior.com.br', 'torcedores.com',
    ],
  },
  {
    id: 'entretenimento', nome: 'Entretenimento em geral', icone: '🍿',
    descricao: 'Humor, cinema, música, mangás, receitas, curiosidades…',
    fontes: [{ tipo: 'ut1', nome: 'manga' }],
    brasil: [
      '9gag.com', 'omelete.com.br', 'adorocinema.com', 'sensacionalista.com.br', 'letras.mus.br',
      'cifraclub.com.br', 'wattpad.com', 'buzzfeed.com', 'webtoons.com', 'tudogostoso.com.br',
      'megacurioso.com.br', 'hypeness.com.br', 'jovemnerd.com.br', 'imdb.com', 'filmow.com',
    ],
  },
  {
    id: 'namoro', nome: 'Namoro e relacionamentos', icone: '💘',
    descricao: 'Tinder, Bumble, Badoo…',
    fontes: [{ tipo: 'ut1', nome: 'dating' }],
    brasil: ['tinder.com', 'gotinder.com', 'bumble.com', 'badoo.com', 'happn.com', 'parperfeito.com.br', 'inner-circle.co'],
  },
  {
    id: 'adulto', nome: 'Conteúdo adulto', icone: '🔞',
    descricao: 'Pornografia e conteúdo explícito.',
    fontes: [{ tipo: 'hagezi', nome: 'nsfw-onlydomains' }],
    brasil: [],
  },
  {
    id: 'pirataria', nome: 'Pirataria e downloads ilegais', icone: '🏴‍☠️',
    descricao: 'Torrents, filmes e programas piratas.',
    fontes: [{ tipo: 'ut1', nome: 'warez' }],
    brasil: ['thepiratebay.org', '1337x.to', 'rarbg.to', 'yts.mx', 'comandotorrents.org', 'bludv.tv', 'redecanais.com'],
  },
  {
    id: 'proxy_vpn', nome: 'Proxys, VPNs e desvios', icone: '🛡️',
    descricao: 'Sites e serviços para contornar o bloqueio (proxys, VPNs, Tor, DNS alternativo). Recomendado sempre bloqueado.',
    fontes: [
      { tipo: 'ut1', nome: 'redirector' }, { tipo: 'ut1', nome: 'strict_redirector' }, { tipo: 'ut1', nome: 'vpn' },
      { tipo: 'hagezi', nome: 'doh-vpn-proxy-bypass-onlydomains' },
    ],
    brasil: [
      'croxyproxy.com', 'croxyproxy.rocks', 'proxysite.com', 'kproxy.com', 'hide.me', 'hidemy.name',
      'hidemyass.com', '4everproxy.com', 'proxyium.com', 'blockaway.net', 'vpnbook.com', 'protonvpn.com',
      'windscribe.com', 'nordvpn.com', 'expressvpn.com', 'surfshark.com', 'hotspotshield.com', 'psiphon.ca',
      'psiphon3.com', 'torproject.org', 'urban-vpn.com', 'hola.org', 'browsec.com', 'zenmate.com',
      'tunnelbear.com', 'translate.goog', 'archive.ph', 'archive.today', 'archive.is', '12ft.io',
    ],
  },
];

export const IDS_CATEGORIAS = CATEGORIAS_VPN.map((c) => c.id);

export function categoriaVpn(id: string): CategoriaVpn | undefined {
  return CATEGORIAS_VPN.find((c) => c.id === id);
}

/** Endereço de cada fonte (o agente baixa de lá; o Radar só informa). */
export function urlDaFonte(f: FonteLista): string {
  return f.tipo === 'ut1'
    ? `https://dsi.ut-capitole.fr/blacklists/download/${f.nome}.tar.gz`
    : `https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/${f.nome}.txt`;
}

/**
 * Sites de trabalho sempre liberados (regras globais criadas na instalação do
 * módulo; o André pode tirar ou pôr outras). Vencem as categorias: a UT1, por
 * exemplo, põe globo.com inteiro em "notícias", mas o Valor fica liberado.
 */
export const SEMPRE_LIBERADOS: string[] = [
  'radarmsa.vercel.app', 'gov.br', 'jus.br', 'mp.br', 'leg.br', 'def.br', 'oab.org.br', 'cfc.org.br',
  'jusbrasil.com.br', 'conjur.com.br', 'migalhas.com.br', 'jota.info', 'valor.globo.com', 'valor.com.br',
  'contabeis.com.br', 'jornalcontabil.com.br', 'portaldecontabilidade.com.br', 'fenacon.org.br',
  'sped.rfb.gov.br', 'nfe.fazenda.gov.br', 'esocial.gov.br', 'caixa.gov.br', 'bb.com.br', 'itau.com.br',
  'bradesco.com.br', 'santander.com.br', 'sicoob.com.br', 'sicredi.com.br', 'serasaexperian.com.br',
  'google.com', 'google.com.br', 'googleapis.com', 'gstatic.com', 'googleusercontent.com',
  'microsoft.com', 'office.com', 'live.com', 'microsoftonline.com', 'zoom.us', 'meet.google.com',
];
