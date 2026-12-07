-- "Apagar conversa" só para quem apagou: até quando o histórico some para essa pessoa.
ALTER TABLE "ParticipanteConversa" ADD COLUMN "limpaAte" TIMESTAMP(3);
