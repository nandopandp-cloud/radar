-- Demanda nova para alguém (lançada, passada ou com a pessoa como colaboradora):
-- vira selo na barra lateral e nos cartões até a pessoa abrir a demanda.
CREATE TABLE "NovidadeDemanda" (
    "demandaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "porNome" TEXT,
    "motivo" TEXT NOT NULL DEFAULT 'nova',
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NovidadeDemanda_pkey" PRIMARY KEY ("demandaId","usuarioId")
);

CREATE INDEX "NovidadeDemanda_usuarioId_idx" ON "NovidadeDemanda"("usuarioId");

ALTER TABLE "NovidadeDemanda" ADD CONSTRAINT "NovidadeDemanda_demandaId_fkey" FOREIGN KEY ("demandaId") REFERENCES "Demanda"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NovidadeDemanda" ADD CONSTRAINT "NovidadeDemanda_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;
