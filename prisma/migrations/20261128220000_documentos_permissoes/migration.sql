-- Permissionamento da área de documentos.
--
-- gestorDocumentos: quem vê todas as pastas e decide quem acessa cada uma.
-- Compartilhamento.nivel: "ver" (abrir e baixar) ou "editar" (também mexer
-- no que está dentro da pasta). Os compartilhamentos que já existem eram só
-- leitura, então ficam como "ver".

ALTER TABLE "Usuario" ADD COLUMN     "gestorDocumentos" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Compartilhamento" ADD COLUMN     "nivel" TEXT NOT NULL DEFAULT 'ver';


ALTER TABLE "Compartilhamento" ADD CONSTRAINT "Compartilhamento_nivel_check"
  CHECK ("nivel" IN ('ver', 'editar'));
-- Editar só faz sentido em pasta.
ALTER TABLE "Compartilhamento" ADD CONSTRAINT "Compartilhamento_nivel_documento_check"
  CHECK ("nivel" = 'ver' OR "pastaId" IS NOT NULL);
