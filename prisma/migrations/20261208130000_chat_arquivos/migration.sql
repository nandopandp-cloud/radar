-- Arquivos e áudios no chat: o conteúdo fica no R2, aqui só os metadados.
ALTER TABLE "Mensagem" ADD COLUMN "arquivoChave" TEXT;
ALTER TABLE "Mensagem" ADD COLUMN "arquivoNome" TEXT;
ALTER TABLE "Mensagem" ADD COLUMN "arquivoTipo" TEXT;
ALTER TABLE "Mensagem" ADD COLUMN "arquivoTamanho" INTEGER;
ALTER TABLE "Mensagem" ADD COLUMN "audioDuracao" INTEGER;

CREATE INDEX "Mensagem_arquivoChave_idx" ON "Mensagem"("arquivoChave");
