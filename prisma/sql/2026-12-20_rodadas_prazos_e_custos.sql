-- Aplicar no Supabase (SQL Editor). Tudo aditivo: o código antigo continua funcionando.
-- 1) Mesa: análise de custo usada, prazo e motivo de encerramento.
-- 2) deal_rounds: histórico de propostas, contrapropostas e notas da mesa.
-- 3) org_cost_settings: custos fixos e banco de insumos da empresa (antes só no navegador).
-- 4) cost_breakdowns: volume projetado e imposto sobre a venda da ficha.
-- RLS ligado nas tabelas novas (o app usa Prisma como postgres, que ignora RLS).

ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "costBreakdownId" TEXT;
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "dueDate" TIMESTAMP(3);
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "closedReason" TEXT;

ALTER TABLE "cost_breakdowns" ADD COLUMN IF NOT EXISTS "projectedVolume" DOUBLE PRECISION NOT NULL DEFAULT 100;
ALTER TABLE "cost_breakdowns" ADD COLUMN IF NOT EXISTS "taxRatePct" DOUBLE PRECISION NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "deal_rounds" (
  "id" TEXT NOT NULL,
  "dealId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "authorRole" TEXT NOT NULL,
  "unitPrice" DOUBLE PRECISION,
  "note" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "deal_rounds_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "deal_rounds_dealId_createdAt_idx" ON "deal_rounds"("dealId", "createdAt");
DO $$ BEGIN
  ALTER TABLE "deal_rounds" ADD CONSTRAINT "deal_rounds_dealId_fkey"
    FOREIGN KEY ("dealId") REFERENCES "deals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "org_cost_settings" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "fixedCostsJson" TEXT NOT NULL DEFAULT '[]',
  "rawMaterialsJson" TEXT NOT NULL DEFAULT '[]',
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "org_cost_settings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "org_cost_settings_organizationId_key" ON "org_cost_settings"("organizationId");
DO $$ BEGIN
  ALTER TABLE "org_cost_settings" ADD CONSTRAINT "org_cost_settings_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "deal_rounds"        ENABLE ROW LEVEL SECURITY;
ALTER TABLE "org_cost_settings"  ENABLE ROW LEVEL SECURITY;
