-- Área de documentos: pastas em árvore e arquivos guardados no R2.
--
-- Substitui o Google Drive da MSA. A hierarquia fica toda no banco; no bucket
-- cada arquivo é só uma chave em documentos/, sem caminho.
--
-- O fim do arquivo cria a árvore inicial do organograma do Grupo MSA. Depois
-- disso as pastas são de quem usa: criar, renomear e excluir é livre.

-- CreateTable
CREATE TABLE "Pasta" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "paiId" TEXT,
    "criadoPorNome" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Pasta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Documento" (
    "id" TEXT NOT NULL,
    "pastaId" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "tamanho" INTEGER NOT NULL,
    "chave" TEXT NOT NULL,
    "origem" TEXT NOT NULL DEFAULT 'upload',
    "autorId" TEXT,
    "autorNome" TEXT NOT NULL,
    "modificadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Documento_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Pasta_paiId_idx" ON "Pasta"("paiId");

-- CreateIndex
CREATE UNIQUE INDEX "Documento_chave_key" ON "Documento"("chave");

-- CreateIndex
CREATE INDEX "Documento_pastaId_nome_idx" ON "Documento"("pastaId", "nome");

-- CreateIndex
CREATE INDEX "Documento_criadoEm_idx" ON "Documento"("criadoEm");

-- AddForeignKey
ALTER TABLE "Pasta" ADD CONSTRAINT "Pasta_paiId_fkey" FOREIGN KEY ("paiId") REFERENCES "Pasta"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Documento" ADD CONSTRAINT "Documento_pastaId_fkey" FOREIGN KEY ("pastaId") REFERENCES "Pasta"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Documento" ADD CONSTRAINT "Documento_autorId_fkey" FOREIGN KEY ("autorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Árvore inicial (Organograma – Grupo MSA). Ids fixos para a migration poder
-- referenciar o pai de cada pasta.
INSERT INTO "Pasta" ("id", "nome", "paiId", "criadoPorNome", "atualizadoEm") VALUES
  ('msa',                      'GRUPO MSA',              NULL,                    'Radar', CURRENT_TIMESTAMP),
  ('msa-contabilidade',        'CONTABILIDADE',          'msa',                   'Radar', CURRENT_TIMESTAMP),
  ('msa-clientes',             'CLIENTES',               'msa-contabilidade',     'Radar', CURRENT_TIMESTAMP),
  ('msa-pj',                   'PESSOA JURÍDICA',        'msa-clientes',          'Radar', CURRENT_TIMESTAMP),
  ('msa-pj-contabil',          'DEPARTAMENTO CONTÁBIL',  'msa-pj',                'Radar', CURRENT_TIMESTAMP),
  ('msa-pj-fiscal',            'DEPARTAMENTO FISCAL',    'msa-pj',                'Radar', CURRENT_TIMESTAMP),
  ('msa-pj-societario',        'DEPARTAMENTO SOCIETÁRIO','msa-pj',                'Radar', CURRENT_TIMESTAMP),
  ('msa-pj-pessoal',           'DEPARTAMENTO PESSOAL',   'msa-pj',                'Radar', CURRENT_TIMESTAMP),
  ('msa-pj-tax',               'TAX ADVISORY',           'msa-pj',                'Radar', CURRENT_TIMESTAMP),
  ('msa-pj-auditoria',         'AUDITORIA',              'msa-pj',                'Radar', CURRENT_TIMESTAMP),
  ('msa-pf',                   'PESSOA FÍSICA',          'msa-clientes',          'Radar', CURRENT_TIMESTAMP),
  ('msa-irpf',                 'IRPF',                   'msa-clientes',          'Radar', CURRENT_TIMESTAMP),
  ('msa-consultoria',          'CONSULTORIA SOCIETÁRIA', 'msa-clientes',          'Radar', CURRENT_TIMESTAMP),
  ('msa-auditoria-revisao',    'AUDITORIA E REVISÃO',    'msa-clientes',          'Radar', CURRENT_TIMESTAMP),
  ('msa-compliance',           'COMPLIANCE',             'msa-clientes',          'Radar', CURRENT_TIMESTAMP),
  ('msa-modelos',              'MODELOS DE DOCUMENTOS',  'msa-contabilidade',     'Radar', CURRENT_TIMESTAMP),
  ('msa-comercial',            'COMERCIAL',              'msa-contabilidade',     'Radar', CURRENT_TIMESTAMP),
  ('msa-financeiro',           'FINANCEIRO',             'msa-contabilidade',     'Radar', CURRENT_TIMESTAMP),
  ('msa-arquivo',              'ARQUIVO',                'msa-contabilidade',     'Radar', CURRENT_TIMESTAMP),
  ('msa-rede-social',          'REDE SOCIAL',            'msa-contabilidade',     'Radar', CURRENT_TIMESTAMP),
  ('msa-controle-interno',     'CONTROLE INTERNO',       'msa-contabilidade',     'Radar', CURRENT_TIMESTAMP),
  ('msa-contabilidade-estudos','ESTUDOS',                'msa-contabilidade',     'Radar', CURRENT_TIMESTAMP),
  ('msa-estudos',              'ESTUDOS',                'msa',                   'Radar', CURRENT_TIMESTAMP),
  ('msa-imobiliario',          'IMOBILIÁRIO',            'msa',                   'Radar', CURRENT_TIMESTAMP);
