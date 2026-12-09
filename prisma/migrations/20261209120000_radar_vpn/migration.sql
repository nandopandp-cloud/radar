-- Radar VPN: agente nas máquinas Windows (filtro de sites, desligamento e registro de uso).
-- AlterTable
ALTER TABLE "Usuario" ADD COLUMN     "gestorVpn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "vpnPerfilId" TEXT;

-- CreateTable
CREATE TABLE "VpnPerfil" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "descricao" TEXT,
    "categorias" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "padrao" BOOLEAN NOT NULL DEFAULT false,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VpnPerfil_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VpnRegra" (
    "id" TEXT NOT NULL,
    "perfilId" TEXT,
    "dominio" TEXT NOT NULL,
    "acao" TEXT NOT NULL,
    "observacao" TEXT,
    "criadoPorNome" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VpnRegra_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VpnMaquina" (
    "id" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "windows" TEXT,
    "versaoAgente" TEXT,
    "tokenHash" TEXT NOT NULL,
    "ultimoSinal" TIMESTAMP(3),
    "ativa" BOOLEAN NOT NULL DEFAULT true,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VpnMaquina_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VpnPareamento" (
    "id" TEXT NOT NULL,
    "codigoHash" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "criadoPorNome" TEXT NOT NULL,
    "expiraEm" TIMESTAMP(3) NOT NULL,
    "usadoEm" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VpnPareamento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VpnEvento" (
    "id" TEXT NOT NULL,
    "maquinaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "em" TIMESTAMP(3) NOT NULL,
    "recebidoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "alerta" BOOLEAN NOT NULL DEFAULT false,
    "vistoEm" TIMESTAMP(3),
    "detalhe" JSONB,

    CONSTRAINT "VpnEvento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VpnPedido" (
    "id" TEXT NOT NULL,
    "maquinaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "dominio" TEXT,
    "minutos" INTEGER,
    "motivo" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pendente',
    "respondidoPorNome" TEXT,
    "respondidoEm" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VpnPedido_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VpnLiberacaoHorario" (
    "id" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "ate" TIMESTAMP(3) NOT NULL,
    "criadoPorNome" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VpnLiberacaoHorario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VpnConfig" (
    "id" TEXT NOT NULL DEFAULT 'geral',
    "inicio" TEXT NOT NULL DEFAULT '06:00',
    "fim" TEXT NOT NULL DEFAULT '18:10',
    "segundosReligar" INTEGER NOT NULL DEFAULT 25,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VpnConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VpnRegra_perfilId_idx" ON "VpnRegra"("perfilId");

-- CreateIndex
CREATE UNIQUE INDEX "VpnMaquina_tokenHash_key" ON "VpnMaquina"("tokenHash");

-- CreateIndex
CREATE INDEX "VpnMaquina_usuarioId_idx" ON "VpnMaquina"("usuarioId");

-- CreateIndex
CREATE UNIQUE INDEX "VpnPareamento_codigoHash_key" ON "VpnPareamento"("codigoHash");

-- CreateIndex
CREATE INDEX "VpnEvento_maquinaId_em_idx" ON "VpnEvento"("maquinaId", "em");

-- CreateIndex
CREATE INDEX "VpnEvento_usuarioId_em_idx" ON "VpnEvento"("usuarioId", "em");

-- CreateIndex
CREATE INDEX "VpnEvento_alerta_vistoEm_idx" ON "VpnEvento"("alerta", "vistoEm");

-- CreateIndex
CREATE INDEX "VpnPedido_status_criadoEm_idx" ON "VpnPedido"("status", "criadoEm");

-- CreateIndex
CREATE INDEX "VpnPedido_usuarioId_criadoEm_idx" ON "VpnPedido"("usuarioId", "criadoEm");

-- CreateIndex
CREATE INDEX "VpnLiberacaoHorario_usuarioId_ate_idx" ON "VpnLiberacaoHorario"("usuarioId", "ate");

-- AddForeignKey
ALTER TABLE "Usuario" ADD CONSTRAINT "Usuario_vpnPerfilId_fkey" FOREIGN KEY ("vpnPerfilId") REFERENCES "VpnPerfil"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VpnRegra" ADD CONSTRAINT "VpnRegra_perfilId_fkey" FOREIGN KEY ("perfilId") REFERENCES "VpnPerfil"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VpnMaquina" ADD CONSTRAINT "VpnMaquina_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VpnPareamento" ADD CONSTRAINT "VpnPareamento_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VpnEvento" ADD CONSTRAINT "VpnEvento_maquinaId_fkey" FOREIGN KEY ("maquinaId") REFERENCES "VpnMaquina"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VpnEvento" ADD CONSTRAINT "VpnEvento_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VpnPedido" ADD CONSTRAINT "VpnPedido_maquinaId_fkey" FOREIGN KEY ("maquinaId") REFERENCES "VpnMaquina"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VpnPedido" ADD CONSTRAINT "VpnPedido_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VpnLiberacaoHorario" ADD CONSTRAINT "VpnLiberacaoHorario_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── Dados iniciais ──────────────────────────────────────────────────────
-- Horário permitido: 06:00 às 18:10 (Brasília); religou fora dele: desliga em 25 s.
INSERT INTO "VpnConfig" ("id", "inicio", "fim", "segundosReligar", "atualizadoEm")
VALUES ('geral', '06:00', '18:10', 25, CURRENT_TIMESTAMP);

-- Perfis: "Padrão" bloqueia todas as categorias; "Livre" só os desvios (proxys/VPNs).
INSERT INTO "VpnPerfil" ("id", "nome", "descricao", "categorias", "padrao", "atualizadoEm") VALUES
  ('vpn_perfil_padrao', 'Padrão', 'Só o que é de trabalho: todas as categorias de distração bloqueadas.', ARRAY['streaming', 'noticias', 'fofoca', 'games', 'redes_sociais', 'apostas', 'esportes', 'entretenimento', 'namoro', 'adulto', 'pirataria', 'proxy_vpn']::TEXT[], true, CURRENT_TIMESTAMP),
  ('vpn_perfil_livre', 'Livre', 'Internet liberada; só proxys e VPNs (que desviariam o controle) ficam bloqueados.', ARRAY['proxy_vpn']::TEXT[], false, CURRENT_TIMESTAMP);

-- Sites de trabalho sempre liberados (valem para todos os perfis; vencem as categorias).
INSERT INTO "VpnRegra" ("id", "perfilId", "dominio", "acao", "observacao", "criadoPorNome")
SELECT 'vpn_regra_' || md5(d), NULL, d, 'liberar', 'Site de trabalho (lista inicial)', 'Radar'
FROM unnest(ARRAY['radarmsa.vercel.app', 'gov.br', 'jus.br', 'mp.br', 'leg.br', 'def.br', 'oab.org.br', 'cfc.org.br', 'jusbrasil.com.br', 'conjur.com.br', 'migalhas.com.br', 'jota.info', 'valor.globo.com', 'valor.com.br', 'contabeis.com.br', 'jornalcontabil.com.br', 'portaldecontabilidade.com.br', 'fenacon.org.br', 'sped.rfb.gov.br', 'nfe.fazenda.gov.br', 'esocial.gov.br', 'caixa.gov.br', 'bb.com.br', 'itau.com.br', 'bradesco.com.br', 'santander.com.br', 'sicoob.com.br', 'sicredi.com.br', 'serasaexperian.com.br', 'google.com', 'google.com.br', 'googleapis.com', 'gstatic.com', 'googleusercontent.com', 'microsoft.com', 'office.com', 'live.com', 'microsoftonline.com', 'zoom.us', 'meet.google.com']::TEXT[]) AS d;
