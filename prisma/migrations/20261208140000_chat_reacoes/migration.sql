-- Reações às mensagens do chat: uma por pessoa em cada mensagem.
CREATE TABLE "ReacaoMensagem" (
    "mensagemId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "emoji" TEXT NOT NULL,
    "criadaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReacaoMensagem_pkey" PRIMARY KEY ("mensagemId","usuarioId")
);

CREATE INDEX "ReacaoMensagem_usuarioId_idx" ON "ReacaoMensagem"("usuarioId");

ALTER TABLE "ReacaoMensagem" ADD CONSTRAINT "ReacaoMensagem_mensagemId_fkey" FOREIGN KEY ("mensagemId") REFERENCES "Mensagem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReacaoMensagem" ADD CONSTRAINT "ReacaoMensagem_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;
