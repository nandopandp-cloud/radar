-- Acesso granular a subpastas: nível "passagem".
--
-- Uma pasta liberada como "passagem" aparece para a pessoa só como caminho:
-- ela entra e vê apenas as subpastas liberadas lá dentro (ex.: CLIENTES com
-- 3 dos 10 clientes). Arquivos soltos da pasta de passagem e as demais
-- subpastas ficam ocultos, e nada pode ser criado nela.

ALTER TABLE "Compartilhamento" DROP CONSTRAINT "Compartilhamento_nivel_check";
ALTER TABLE "Compartilhamento" ADD CONSTRAINT "Compartilhamento_nivel_check"
  CHECK ("nivel" IN ('ver', 'editar', 'passagem'));

-- Só "ver" vale para arquivo avulso; "editar" e "passagem" são de pasta.
ALTER TABLE "Compartilhamento" DROP CONSTRAINT "Compartilhamento_nivel_documento_check";
ALTER TABLE "Compartilhamento" ADD CONSTRAINT "Compartilhamento_nivel_documento_check"
  CHECK ("nivel" = 'ver' OR "pastaId" IS NOT NULL);
