-- Ajustes da área de documentos:
--   · cor e emoji por pasta;
--   · a mesma chave do R2 pode ser usada por mais de um documento (duplicar
--     não copia bytes — o objeto sai do bucket quando nenhuma linha o usa);
--   · compartilhamento de pasta ou documento com pessoas que não têm a área.

DROP INDEX "Documento_chave_key";

ALTER TABLE "Pasta" ADD COLUMN     "cor" TEXT,
ADD COLUMN     "emoji" TEXT;

CREATE TABLE "Compartilhamento" (
    "id" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "pastaId" TEXT,
    "documentoId" TEXT,
    "criadoPorNome" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Compartilhamento_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Compartilhamento_pastaId_idx" ON "Compartilhamento"("pastaId");

CREATE INDEX "Compartilhamento_documentoId_idx" ON "Compartilhamento"("documentoId");

CREATE UNIQUE INDEX "Compartilhamento_usuarioId_pastaId_key" ON "Compartilhamento"("usuarioId", "pastaId");

CREATE UNIQUE INDEX "Compartilhamento_usuarioId_documentoId_key" ON "Compartilhamento"("usuarioId", "documentoId");

CREATE INDEX "Documento_chave_idx" ON "Documento"("chave");

ALTER TABLE "Compartilhamento" ADD CONSTRAINT "Compartilhamento_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Compartilhamento" ADD CONSTRAINT "Compartilhamento_pastaId_fkey" FOREIGN KEY ("pastaId") REFERENCES "Pasta"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Compartilhamento" ADD CONSTRAINT "Compartilhamento_documentoId_fkey" FOREIGN KEY ("documentoId") REFERENCES "Documento"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Um compartilhamento aponta para uma pasta ou para um documento, nunca os dois.
ALTER TABLE "Compartilhamento" ADD CONSTRAINT "Compartilhamento_alvo_check"
  CHECK (("pastaId" IS NULL) <> ("documentoId" IS NULL));
