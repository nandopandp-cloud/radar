# Chamada de vídeo (Google Meet)

O botão de câmera no topo de cada conversa cria uma sala nova no Google Meet com
a conta Google de quem clicou e manda na conversa um cartão "Chamada de vídeo"
com o botão **Entrar** (o link é `https://meet.google.com/abc-mnop-xyz`).

- **Quem chama:** a câmera abre uma aba nova em `/chamada/nova`
  (`app/chamada/nova/page.tsx`), que vai ao Google e volta na própria aba
  (OAuth com `prompt=none`): quem já autorizou passa direto, sem ver nada; só
  na primeira vez o Google mostra a tela dele. O Radar lembra qual conta Google
  autorizou (escopos `openid email`, guardado no navegador) e manda
  `login_hint` nas próximas — assim, mesmo com várias contas Google abertas, o
  Google não pergunta de novo. Se a tentativa silenciosa falhar, a segunda vai
  sem `prompt` (o Google mostra só o mínimo), nunca forçando o consentimento. A aba cria a sala, manda o convite para a conversa e
  segue para o Meet. Se o navegador bloquear a aba, cai no caminho antigo
  (janela do Google + cartão "Entrar").
- **Quem recebe:** aparece o aviso de chamada (`AvisoChamada.tsx`) por cima
  de tudo, com toque (numa aba só), foto e nome; "Atender" abre o Meet direto
  (não precisa autorizar nada — só estar com o Google aberto no navegador);
  "Recusar" fecha. Some sozinho em 45 s; o convite fica na conversa. Toca só
  para chamadas criadas há menos de 1 minuto.
- Roda no navegador (`lib/google-meet.ts`), com o mesmo cliente OAuth da
  importação do Drive (`NEXT_PUBLIC_GOOGLE_CLIENT_ID`). Escopo só
  `meetings.space.created`: o Radar cria salas e mais nada (não lê agenda,
  gravações nem participantes).
- Na primeira vez de cada aba, o Google pede autorização (janela do Google) e o
  cartão aparece na conversa; dali em diante (cerca de 1 hora), o Meet abre
  numa aba nova no próprio clique.
- A sala é criada com acesso "OPEN": quem tem o link entra sem esperar
  aprovação — o link só circula no chat da equipe. Se a conta não aceitar essa
  configuração, a sala é criada com a configuração padrão da conta.
- O servidor só aceita links `https://meet.google.com/xxx-xxxx-xxx`
  (`Mensagem.chamada`).

## Custo

O Meet é gratuito com conta Google comum: conversa a dois sem limite de tempo;
3 ou mais pessoas, até 60 minutos (aviso aos 50), até 100 participantes. Com
Google Workspace pago, reuniões em grupo vão até 24 horas. O limite vale pela
conta de quem **cria** a chamada.

## Configuração no Google Cloud (uma vez)

No mesmo projeto do Google Cloud do cliente OAuth do Drive:

1. **APIs e serviços → Biblioteca → "Google Meet REST API" → Ativar.**
2. **Google Auth Platform → Acesso a dados → Adicionar ou remover escopos**:
   marcar `.../auth/meetings.space.created` ("Criar novas salas de reunião do
   Meet") → Atualizar → Salvar.
3. **Google Auth Platform → Clientes → (o cliente Web do Radar) → URIs de
   redirecionamento autorizados**: adicionar
   `https://radarmsa.vercel.app/chamada/nova` → Salvar. Sem isso, a aba da
   chamada mostra o erro `redirect_uri_mismatch` do Google.
4. **Google Auth Platform → Público-alvo**:
   - "Interno" (Google Workspace): nada mais a fazer — vale para todos da
     organização.
   - "Externo" em teste: só as contas em **Usuários de teste** conseguem criar
     chamadas — cadastrar os e-mails da equipe ali (até 100). Para liberar para
     qualquer conta, publicar o app (o Google pode pedir verificação).

Sem a API ativada, o botão avisa "A API do Google Meet ainda não foi ativada no
Google Cloud do Radar".
