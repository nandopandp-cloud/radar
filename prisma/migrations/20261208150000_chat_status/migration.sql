-- Status da pessoa no chat (disponível, ocupado, em reunião, ausente, aparecer offline).
ALTER TABLE "Usuario" ADD COLUMN "statusChat" TEXT NOT NULL DEFAULT 'DISPONIVEL';
