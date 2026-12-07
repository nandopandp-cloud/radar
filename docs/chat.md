# Chat da equipe (aba Conversas)

Conversas diretas (uma por dupla) e grupos de trabalho. As mensagens ficam no
Postgres (tabelas Conversa, ParticipanteConversa, Mensagem); a entrega na hora
é feita pelo Pusher Channels.

## Quem vê

Liberado para toda a equipe em 08/12/2026 (Pusher configurado, `CHAT_PARA_TODOS=1`).

- Enquanto `CHAT_PARA_TODOS` não for `1` na Vercel, só contas com
  `recursosExperimentais` (a de demonstração) veem a aba.
- Quem entrou na conta de outra pessoa por link de acesso não abre as
  conversas dela.
- Ninguém lê conversa da qual não participa — nem admin do Radar.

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
