-- Chamada de vídeo (Google Meet) numa mensagem do chat.
ALTER TABLE "Mensagem" ADD COLUMN "chamada" JSONB;
