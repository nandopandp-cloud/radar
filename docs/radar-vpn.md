# Radar VPN

Controle de uso das máquinas Windows da MSA. O nome é "VPN", mas não há
túnel: um agente na máquina filtra os sites, desliga no fim do expediente e
registra o uso. O André controla tudo pelo módulo **Radar VPN** do Radar.

## Partes

| Onde | O quê |
|---|---|
| `components/TelaVpn.tsx`, `app/api/vpn/*` | Módulo do André: só quem tem `gestorVpn` (o André) e a conta de teste (`recursosExperimentais`). |
| `app/api/vpn/agente/*` | API do agente. Sem sessão: autenticação pelo token da máquina (só o hash fica no banco). Liberada no `middleware.ts`. |
| `lib/vpn-categorias.ts` | As 12 categorias, com as fontes (UT1 e HaGeZi), a lista brasileira e os sites sempre liberados. |
| `vpn-agente/` | O agente (Go, só bibliotecas oficiais `golang.org/x/*`) e o instalador. |

## Como o agente funciona

- **Serviço do Windows** `RadarVPN`, como sistema. Usuário comum não para nem remove. Se cair, o Windows o religa em 3 s.
- **Hora:** usa a hora do Radar, que chega a cada consulta, e não o relógio da máquina. Calcula 18:10 sempre em Brasília, então o fuso do Windows não muda nada. Mudança de relógio ou de fuso vira alerta.
- **Horário:**
  - Avisos às 18:00, 18:05 e 18:09, numa janela do Edge sem barra de endereço, com contagem regressiva e **Pedir mais tempo**.
  - Desligamento às 18:10, mesmo sem internet.
  - Se religarem fora do horário (ou a máquina voltar da suspensão), ela desliga em 25 s e gera o alerta "religou fora do horário".
  - Nos primeiros 15 minutos depois de instalar, o horário não é cobrado.
- **Filtro:**
  - O DNS das placas de rede aponta para o agente (127.0.0.1). Nome bloqueado responde 127.0.0.1, onde fica a página de bloqueio. O resto sai pelo DoH (1.1.1.1 e 8.8.8.8, porta 443).
  - O firewall bloqueia DNS externo (portas 53 e 853).
  - Chrome, Edge, Brave e Firefox ficam sem DNS seguro próprio e sem proxy, por política.
  - A página de bloqueio é HTTPS com um certificado gerado em cada máquina e instalado só nela. O botão "Solicitar acesso" cai em **Pedidos** no módulo.
- **Desvios:** Tor, VPNs, Opera (que tem VPN embutida) e navegadores portáteis (fora de "Arquivos de Programas") são fechados e geram alerta.
- **Registro de uso:**
  - eventos: ligou, entrou, bloqueou a tela, desbloqueou, saiu, suspendeu, desligou;
  - guardados em disco sem internet;
  - desligamento sem o procedimento normal (energia, botão) é detectado no religar;
  - a inicialização rápida do Windows fica desligada, senão o desligamento é só uma hibernação.
- **Política:** consultada a cada minuto, e a cada 10 s perto do desligamento ou com pedido pendente. A resposta é 304 quando nada mudou.
- **Listas:** baixadas direto da fonte uma vez por dia (cerca de 500 mil sites, ~90 MB de memória). Nada passa pelo banco.
- **Arquivos:**
  - `C:\Program Files\Radar VPN\RadarVPN.exe`;
  - dados em `C:\ProgramData\RadarVPN` (só sistema e administradores leem): token, certificado, listas, fila e o log `radarvpn.log`.

## Gerar o instalador

```bash
cd vpn-agente && ./compilar.sh      # → dist/Instalar Radar VPN.exe (Windows 64 bits)
```

O agente vai dentro do instalador. Copiar o `.exe` direto para o pendrive evita o aviso do SmartScreen. Se o arquivo vier baixado da internet: "Mais informações → Executar assim mesmo".

## Instalar numa máquina

1. No Radar, abra **Radar VPN → Instalar em uma máquina**, escolha o colaborador e copie o código (vale 24 h, uso único).
2. Na máquina, abra **Instalar Radar VPN.exe** e siga as telas. Ao clicar em Instalar, o Windows pede a senha de **administrador**.
3. A máquina aparece em **Visão geral → Máquinas** em instantes.

Para atualizar, rode o instalador novo. Ele percebe a instalação existente e mantém o pareamento.

## Remover

Configurações → Aplicativos → **Radar VPN** → Desinstalar. Só administrador
consegue. O André recebe o alerta "Radar VPN removido". Reinicie depois.

## Limites conhecidos

- Quem tem a senha de administrador ou acesso físico (formatar, dar boot por pendrive) consegue tirar o agente. Os colaboradores devem ficar só como usuários comuns.
- O alerta "parou de dar sinal" aparece quando uma máquina ligada some sem desligar: falta de internet, queda de energia ou tentativa de derrubar o agente.
- O executável ainda não tem o ícone do Radar (falta a ferramenta de recursos do Windows). As telas têm a identidade visual normalmente.
- Os colaboradores precisam ser informados da política (LGPD). Não registramos o conteúdo acessado.
