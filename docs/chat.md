# Chat da equipe (Conversas)

Conversas diretas (uma por dupla) e grupos de trabalho. As mensagens ficam no
Postgres (tabelas Conversa, ParticipanteConversa, Mensagem); a entrega na hora
é feita pelo Pusher Channels.

Desde 07/12/2026 o chat não é mais uma página: é uma bandeja flutuante
(components/chat/BandejaChat.tsx) aberta pelo botão redondo no canto inferior
direito ou pelo item "Conversas" do menu, por cima de qualquer tela. Compacta
(lista ou conversa) ou ampliada (as duas lado a lado); no celular ocupa a tela
toda. Links antigos com `?aba=chat` abrem a bandeja.

## Quem vê

Liberado para toda a equipe em 08/12/2026 (Pusher configurado, `CHAT_PARA_TODOS=1`).

- Enquanto `CHAT_PARA_TODOS` não for `1` na Vercel, só contas com
  `recursosExperimentais` (a de demonstração) veem a aba.
- Quem entrou na conta de outra pessoa por link de acesso não abre as
  conversas dela.
- Ninguém lê conversa da qual não participa — nem admin do Radar.

## Avisos de mensagem nova

- Som curto (components/chat/somChat.ts, Web Audio) quando chega mensagem de
  outra pessoa fora da conversa à vista; sino na bandeja liga/desliga.
- Contador vermelho no ícone da aba e "(n)" no título enquanto houver não
  lidas. Chegou mensagem com a pessoa em outra aba ou outro programa: ícone e
  título piscam ("💬 Fulano mandou mensagem") até ela voltar
  (components/chat/avisoNaAba.ts; o relógio roda num Worker porque o Chrome
  reduz timers de abas escondidas). Com a aba escondida, quem entrega é o
  Pusher — sem ele, a conferência periódica só roda com a aba à vista.
- Botão flutuante pulsa com não lidas.

## Arquivos e áudios

- Clipe, arrastar para a conversa ou colar (Ctrl+V) anexam até 10 arquivos por
  vez, 10MB cada. Cada arquivo vira uma mensagem; o texto digitado vai de
  legenda no primeiro.
- Microfone (aparece com o campo vazio) grava voz pelo navegador
  (MediaRecorder: WebM/Opus no Chrome, MP4 no Safari), até 10 minutos. A
  duração medida ao gravar fica em `audioDuracao`, porque o WebM do Chrome
  não a traz no arquivo.
- O conteúdo vai direto do navegador ao R2, em `chat/<conversa>/<autor>/<uuid>`,
  como os anexos de demanda (mesmo bucket e mesma regra de CORS). O envio da
  mensagem confere a pasta e o tamanho no bucket.
- `/api/chat/arquivos/<mensagemId>` confere se quem pede está na conversa e
  redireciona para um link curto do R2 (`?baixar=1` força download).
- Apagar a mensagem ou o grupo tira o arquivo do R2 na hora; o cron diário
  apaga o que sobrar sem mensagem (envio abandonado, conversa apagada).

## Responder

"Responder" fica na barra da mensagem (passar o mouse ou tocar). Aparece
"Respondendo a…" em cima do campo (Esc ou o X cancelam) e a mensagem enviada
mostra o trecho citado; clicar nele rola até a original e a destaca. Vale para
texto, arquivo e áudio. A resposta guarda `Mensagem.respostaAId` (só da mesma
conversa); se a original for apagada, a citação vira "Mensagem apagada".

## Encaminhar

"Encaminhar" fica na barra da mensagem. Abre a escolha de destinos (conversas
que a pessoa já tem e, embaixo, quem ainda não tem conversa com ela; até 10 de
uma vez). Cada destino recebe uma mensagem nova, de quem encaminhou, com o
selo "Encaminhada" (`Mensagem.encaminhada`). Arquivo e áudio ganham a própria
cópia no R2 (CopyObject), então apagar a original não afeta as encaminhadas.
Só encaminha quem participa da conversa de origem.

Várias de uma vez: "Encaminhar" numa mensagem liga o modo de seleção com ela
marcada (ou ⋯ → "Selecionar mensagens"); clicar marca/desmarca as outras e a
barra embaixo encaminha todas (até 30), na ordem original. Esc sai da seleção.
Rota: `POST /api/chat/encaminhar { mensagens, conversas, pessoas }`.

## Apagar conversa

Só **administradores** (perfil ADMIN — hoje André e Fernanda) têm a opção; para
os demais ela nem aparece no menu, e a rota responde 403 (o perfil é lido do
banco a cada pedido).

⋯ → "Apagar conversa" apaga só para quem pediu (`ParticipanteConversa.limpaAte`):
o histórico até ali some para essa pessoa e a conversa sai da lista; os outros
continuam vendo tudo. Mensagem nova traz a conversa de volta, só com o que veio
depois. Grupo: o membro continua no grupo. Apagar o grupo para todos segue
sendo do administrador, em "Detalhes".

## Formatação do texto

O campo de escrever é um editor com a formatação à vista
(`components/chat/EditorMensagem.tsx`, contentEditable + execCommand, sem
biblioteca): a pessoa seleciona e vê o negrito, a cor ou o link na hora, sem
marcas. Botão "Aa" mostra a barra (negrito, itálico, tachado, cor do texto,
link, código, bloco de código, lista, lista numerada, citação); os botões
acendem conforme o formato onde está o cursor; com o cursor num link, o botão
de link o desfaz. Atalhos Ctrl/⌘+B, I, E, K e Ctrl/⌘+Shift+X. Enter envia;
Shift+Enter quebra a linha (numa lista, cria novo item). Colar entra como texto
simples (formatação de Word/sites não vem junto).

Por baixo, nada mudou para o servidor: a cada alteração o editor vira texto
com marcas no estilo WhatsApp/Slack (`editorParaMarcas` em `lib/formato.ts`) —
`*negrito*`, `_itálico_`, `~tachado~`, `` `código` ``, ```` ``` ```` blocos,
`[texto](https://…)`, `{{verde:texto}}` (vermelho, laranja, verde, azul, roxo,
cinza), `- item`, `1. item`, `> citação` — e é isso que vai para o banco. Para
editar uma mensagem, `marcasParaHtml` monta de volta o conteúdo formatado
(tudo escapado). O balão interpreta com `lerBlocos` e monta elementos React:
HTML digitado nunca vira elemento. Prévias, avisos e citações usam
`semFormatacao`.

## GIFs

Botão "GIF": busca no GIPHY (o Tenor, do Google, fechou a API em 30/06/2026),
com "Em alta" quando vazio; clicar manda. A busca passa pelo servidor
(`/api/chat/gifs`) com a chave em `GIPHY_API_KEY` (só na Vercel) e cada busca
fica guardada 1 h para poupar a cota (a chave gratuita do GIPHY tem limite por
hora). Classificação "g" (adequado para todos). A mensagem guarda
`Mensagem.gif` ({ id, url, largura, altura, titulo }) e o servidor só aceita
endereços do GIPHY. Sem a chave, o seletor avisa que os GIFs não foram
configurados. O rodapé "Powered by GIPHY" é exigência dos termos do GIPHY.

## Imagens

Clicar numa imagem abre o visualizador por cima do Radar (Ctrl/Cmd+clique ainda
abre numa aba): zoom pelos botões, roda do mouse, duplo clique ou pinça no
celular; arrastar quando ampliada; girar 90°; baixar; setas (e ← →) para as
outras imagens da conversa. Atalhos: + − 0, R / Shift+R, Esc.

## Status

Cada pessoa escolhe no topo da lista de conversas: Disponível, Ocupado, Em
reunião, Ausente ou Aparecer offline. A bolinha aparece na foto (lista,
cabeçalho da conversa, membros do grupo, escolha de pessoas e rodapé da barra
lateral) e o nome do status aparece no cabeçalho da conversa direta.

- Estar conectado vem do canal de presença do Pusher (`presence-radar-chat`):
  quem fecha o Radar vira Offline sozinho, sem nenhuma chamada periódica.
- A escolha fica em `Usuario.statusChat` e chega aos outros pelo evento
  `status` no canal de presença. Sem Pusher, só a escolha aparece (não dá para
  saber quem está conectado).
- "Aparecer offline": os outros veem Offline; a própria pessoa vê a escolha.

## Várias conversas ao mesmo tempo (janelas)

No computador, com a bandeja reduzida, a bandeja mostra só a lista e cada
conversa clicada abre numa janela própria, encaixada embaixo à esquerda da
bandeja (a mais recente fica mais perto dela). Cada janela minimiza (fica só o
cabeçalho; clicar nele também alterna) e fecha. Minimizada, mostra o contador de
não lidas e pulsa quando chega mensagem — e não marca nada como lido até ser
aberta. Cabem tantas quanto a largura da tela permite; as que sobram ficam
guardadas e voltam quando abrir espaço (até 6). As janelas abertas ficam em
`localStorage` (`radar:chat-janelas`) e voltam ao recarregar.

Arrastar pelo cabeçalho solta a janela onde a pessoa quiser (fica por cima da
bandeja, guardada com a posição); clique simples no cabeçalho, sem arrastar,
continua minimizando/abrindo. Clicar numa janela solta a traz para a frente; o
botão "Encaixar de volta" a devolve à fila de baixo. A posição é ajustada para
a janela nunca sair da tela (inclusive quando a tela muda de tamanho).

Cada janela também maximiza (quase a tela toda, por cima da bandeja e das
outras; uma de cada vez) e volta ao tamanho normal.

Com a bandeja ampliada a conversa abre dentro dela, como antes; reduzir com uma
conversa aberta a transforma em janela. No celular não há janelas: a conversa
abre em tela cheia.

## Abrir e fechar

A bandeja abre como um círculo que cresce a partir do botão redondo e fecha
encolhendo de volta para ele; no celular, a tela cheia sobe de baixo. Na
compacta, entrar numa conversa desliza da direita e voltar desliza da esquerda.
Quem pede menos movimento no sistema não vê nenhuma dessas animações.

## Reações

Ao passar o mouse sobre uma mensagem (no celular, tocando nela) aparece uma
barra com 👍 👎 ❤️ 🎉 🚀 e um **+**; na mensagem própria, a mesma barra tem editar e apagar.

- O **+** abre o painel de emojis (`components/chat/PainelEmojis.tsx`, o mesmo
  do campo de escrever): busca em português ("joia", "café", "prazo"), abas por
  grupo e os usados recentemente neste navegador. A base fica em `lib/emojis.ts`.
- Qualquer emoji vale como reação, mas só emoji: o servidor confere com
  `ehReacao` (`lib/chat.ts`), que aceita tom de pele, combinações (🤦‍♂️) e
  bandeiras, e recusa texto comum.

- Uma reação por pessoa em cada mensagem: escolher outra troca; escolher a
  mesma (ou clicar no contador dela embaixo do balão) tira.
- O contador mostra quantos reagiram. Passar o mouse nele (no celular, tocar)
  abre um cartão com foto e nome de quem reagiu; no celular, a ação de reagir
  fica num botão dentro do cartão.
- Reação não toca som nem conta como mensagem não lida.
- Fica na tabela `ReacaoMensagem` e chega aos outros pelo mesmo evento de
  mensagem alterada do Pusher. Apagar a mensagem apaga as reações dela.

## Menções (@)

Digitar `@` no campo de escrever (no começo ou depois de um espaço) abre a
lista das pessoas ativas da conversa; ↑↓ escolhem, Enter/Tab marcam, Esc fecha.
A pessoa entra como um bloquinho no texto (apaga inteiro).

- No banco, a menção é a marca `{{@id:Nome}}` (`lib/formato.ts`): o nome vai
  junto para aparecer mesmo sem a lista de pessoas. Prévia e citação mostram
  `@Nome`.
- O servidor só aceita marcar quem está na conversa (`soMencoesDaConversa`):
  a menção a outra pessoa vira `@Nome` comum.
- Quem foi marcado vê o balão com faixa âmbar e o próprio nome em destaque, um
  `@` na conversa da lista (`ConversaUI.mencoes`, das não lidas) e um aviso
  próprio: "Fulano mencionou você".

## Grupos

Quem cria é administrador. Administrador renomeia, adiciona, remove, promove
e apaga o grupo. Qualquer membro sai quando quiser. Saiu o último
administrador: quem está há mais tempo assume. Saiu o último membro: o grupo
é apagado.

## Tempo real (Pusher)

Variáveis na Vercel (Production):

| Variável | Valor |
| --- | --- |
| `PUSHER_APP_ID` | app_id do app no painel do Pusher |
| `PUSHER_KEY` | key |
| `PUSHER_SECRET` | secret (sensível) |
| `PUSHER_CLUSTER` | `sa1` |
| `NEXT_PUBLIC_PUSHER_KEY` | a mesma key |
| `NEXT_PUBLIC_PUSHER_CLUSTER` | `sa1` |

Cada pessoa escuta só o próprio canal privado (`private-usuario-<id>`),
autorizado em `/api/chat/tempo-real`. Sem essas variáveis o chat funciona,
mas confere novidades a cada 10–15 s — o que, com a equipe toda, passaria do
limite de chamadas do plano grátis da Vercel. Por isso o Pusher vem antes de
liberar para todos.
