-- Disputa às cegas (várias propostas por mesa) e carteira do Closer (retenção de 45 dias + antecipação).
-- Aditivo e idempotente. Aplicar junto com o merge do PR.

CREATE TABLE IF NOT EXISTS "deal_proposals" (
  "id" TEXT NOT NULL,
  "dealId" TEXT NOT NULL,
  "closerId" TEXT NOT NULL,
  "unitPrice" DOUBLE PRECISION NOT NULL,
  "note" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ATIVA',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "deal_proposals_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "deal_proposals_dealId_closerId_key" ON "deal_proposals"("dealId","closerId");
CREATE INDEX IF NOT EXISTS "deal_proposals_closerId_status_idx" ON "deal_proposals"("closerId","status");
DO $$ BEGIN
  ALTER TABLE "deal_proposals" ADD CONSTRAINT "deal_proposals_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "deals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "deal_proposals" ADD CONSTRAINT "deal_proposals_closerId_fkey" FOREIGN KEY ("closerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "commission_payouts" (
  "id" TEXT NOT NULL,
  "dealId" TEXT NOT NULL,
  "closerId" TEXT NOT NULL,
  "amount" DOUBLE PRECISION NOT NULL,
  "availableAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'RETIDA',
  "advanceFeePct" DOUBLE PRECISION,
  "advanceFee" DOUBLE PRECISION,
  "netAmount" DOUBLE PRECISION,
  "requestedAt" TIMESTAMP(3),
  "paidAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "commission_payouts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "commission_payouts_dealId_key" ON "commission_payouts"("dealId");
CREATE INDEX IF NOT EXISTS "commission_payouts_closerId_status_idx" ON "commission_payouts"("closerId","status");
CREATE INDEX IF NOT EXISTS "commission_payouts_status_availableAt_idx" ON "commission_payouts"("status","availableAt");
DO $$ BEGIN
  ALTER TABLE "commission_payouts" ADD CONSTRAINT "commission_payouts_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "deals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "commission_payouts" ADD CONSTRAINT "commission_payouts_closerId_fkey" FOREIGN KEY ("closerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "badge_config" ADD COLUMN IF NOT EXISTS "holdDays" INTEGER NOT NULL DEFAULT 45;
ALTER TABLE "badge_tiers" ADD COLUMN IF NOT EXISTS "advanceFeePct" DOUBLE PRECISION;
UPDATE "badge_tiers" SET "advanceFeePct" = CASE "level" WHEN 1 THEN 3 WHEN 2 THEN 2.5 WHEN 3 THEN 2 ELSE 1.5 END
  WHERE "side" = 'CLOSER' AND "advanceFeePct" IS NULL;

-- Mesa que já tinha proposta do modelo antigo vira uma proposta da disputa.
INSERT INTO "deal_proposals" ("id","dealId","closerId","unitPrice","status")
SELECT gen_random_uuid()::text, d."id", d."closerId", d."currentValue", 'ATIVA'
FROM "deals" d
WHERE d."status" = 'PENDING_APPROVAL' AND d."closerId" IS NOT NULL AND d."currentValue" IS NOT NULL
ON CONFLICT DO NOTHING;

ALTER TABLE "deal_proposals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "commission_payouts" ENABLE ROW LEVEL SECURITY;
