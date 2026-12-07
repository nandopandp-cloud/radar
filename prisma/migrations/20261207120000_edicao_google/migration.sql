-- Edição de documentos do Radar no Google Docs/Planilhas/Apresentações:
-- uma linha por pessoa e documento em edição, com o id da cópia no Google.

CREATE TABLE "EdicaoGoogle" (
    "id" TEXT NOT NULL,
    "documentoId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "googleId" TEXT NOT NULL,
    "versao" TIMESTAMP(3) NOT NULL,
    "googleModificadoEm" TIMESTAMP(3),
    "iniciadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sincronizadoEm" TIMESTAMP(3),

    CONSTRAINT "EdicaoGoogle_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EdicaoGoogle_usuarioId_idx" ON "EdicaoGoogle"("usuarioId");

CREATE UNIQUE INDEX "EdicaoGoogle_documentoId_usuarioId_key" ON "EdicaoGoogle"("documentoId", "usuarioId");

ALTER TABLE "EdicaoGoogle" ADD CONSTRAINT "EdicaoGoogle_documentoId_fkey" FOREIGN KEY ("documentoId") REFERENCES "Documento"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EdicaoGoogle" ADD CONSTRAINT "EdicaoGoogle_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

