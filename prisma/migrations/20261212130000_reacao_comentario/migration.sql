-- Reações nos comentários das demandas (como no chat: uma por pessoa, qualquer emoji).
-- CreateTable
CREATE TABLE "ReacaoComentario" (
    "comentarioId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "emoji" TEXT NOT NULL,
    "criadaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReacaoComentario_pkey" PRIMARY KEY ("comentarioId","usuarioId")
);

-- CreateIndex
CREATE INDEX "ReacaoComentario_usuarioId_idx" ON "ReacaoComentario"("usuarioId");

-- AddForeignKey
ALTER TABLE "ReacaoComentario" ADD CONSTRAINT "ReacaoComentario_comentarioId_fkey" FOREIGN KEY ("comentarioId") REFERENCES "Comentario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReacaoComentario" ADD CONSTRAINT "ReacaoComentario_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

