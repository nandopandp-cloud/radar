# Importar do Google Drive — configuração

A área de documentos traz arquivos e pastas direto do Google Drive (botão
"Importar do Google Drive", links arrastados de uma aba do Drive e atalhos
.gdoc/.gsheet). Tudo roda no navegador de quem importa, com o login Google
dessa pessoa; o Radar só precisa de uma credencial própria no Google Cloud.

Sem as variáveis abaixo, o botão aparece mas explica que a importação não
está ativa e sugere baixar pelo Drive.

## Variáveis (Vercel → Settings → Environment Variables, Production)

| Variável | De onde vem |
|---|---|
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Credenciais → ID do cliente OAuth (Aplicativo da Web) |
| `NEXT_PUBLIC_GOOGLE_API_KEY` | Credenciais → Chave de API (usada pelo seletor do Google) |
| `NEXT_PUBLIC_GOOGLE_APP_ID` | Número do projeto (opcional) |

São públicas por natureza (vão para o navegador). Depois de mudar, é preciso
um novo deploy: o Next embute `NEXT_PUBLIC_*` no build.

## Google Cloud

1. Projeto próprio do Radar.
2. Ativar **Google Drive API** e **Google Picker API**.
3. Tela de consentimento OAuth: público **Externo**, status **Em teste**, com
   as contas Google que vão importar cadastradas como usuários de teste. O
   escopo usado é `drive.readonly` (restrito): em teste ele funciona para os
   usuários cadastrados, com o aviso "o Google não verificou este app".
4. ID do cliente OAuth do tipo **Aplicativo da Web**, com a origem JavaScript
   `https://radarmsa.vercel.app` (e `http://localhost:3000` para desenvolvimento).
5. Chave de API restrita a sites `https://radarmsa.vercel.app/*` e à Google
   Picker API.

## Limites

- Documentos, Planilhas e Apresentações do Google são convertidos para
  .docx/.xlsx/.pptx; o Google só converte até 10 MB por arquivo. Acima disso,
  o aviso final orienta a baixar pelo Drive.
- Formulários, sites e mapas do Google não viram arquivo e são pulados.
