-- Chat da equipe: conversas diretas e grupos de trabalho.
CREATE TABLE "Conversa" (
    "id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "nome" TEXT,
    "chaveDireta" TEXT,
    "criadaPorId" TEXT,
    "criadaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultimaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Conversa_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Conversa_tipo_check" CHECK ("tipo" IN ('DIRETA', 'GRUPO'))
);
CREATE UNIQUE INDEX "Conversa_chaveDireta_key" ON "Conversa"("chaveDireta");
CREATE INDEX "Conversa_ultimaEm_idx" ON "Conversa"("ultimaEm");

CREATE TABLE "ParticipanteConversa" (
    "id" TEXT NOT NULL,
    "conversaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "administrador" BOOLEAN NOT NULL DEFAULT false,
    "lidaAte" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "entrouEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ParticipanteConversa_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ParticipanteConversa_conversaId_usuarioId_key" ON "ParticipanteConversa"("conversaId", "usuarioId");
CREATE INDEX "ParticipanteConversa_usuarioId_idx" ON "ParticipanteConversa"("usuarioId");
ALTER TABLE "ParticipanteConversa" ADD CONSTRAINT "ParticipanteConversa_conversaId_fkey" FOREIGN KEY ("conversaId") REFERENCES "Conversa"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ParticipanteConversa" ADD CONSTRAINT "ParticipanteConversa_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "Mensagem" (
    "id" TEXT NOT NULL,
    "conversaId" TEXT NOT NULL,
    "autorId" TEXT,
    "texto" TEXT NOT NULL,
    "tipo" TEXT NOT NULL DEFAULT 'TEXTO',
    "criadaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "editadaEm" TIMESTAMP(3),
    "apagadaEm" TIMESTAMP(3),
    CONSTRAINT "Mensagem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Mensagem_tipo_check" CHECK ("tipo" IN ('TEXTO', 'SISTEMA'))
);
CREATE INDEX "Mensagem_conversaId_criadaEm_idx" ON "Mensagem"("conversaId", "criadaEm");
ALTER TABLE "Mensagem" ADD CONSTRAINT "Mensagem_conversaId_fkey" FOREIGN KEY ("conversaId") REFERENCES "Conversa"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Mensagem" ADD CONSTRAINT "Mensagem_autorId_fkey" FOREIGN KEY ("autorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
