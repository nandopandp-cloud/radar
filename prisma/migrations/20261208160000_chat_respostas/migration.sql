-- Resposta a uma mensagem: aponta para a mensagem citada.
ALTER TABLE "Mensagem" ADD COLUMN "respostaAId" TEXT;
ALTER TABLE "Mensagem" ADD CONSTRAINT "Mensagem_respostaAId_fkey" FOREIGN KEY ("respostaAId") REFERENCES "Mensagem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
