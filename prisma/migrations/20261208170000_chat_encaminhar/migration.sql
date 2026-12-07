-- Mensagem encaminhada de outra conversa.
ALTER TABLE "Mensagem" ADD COLUMN "encaminhada" BOOLEAN NOT NULL DEFAULT false;
