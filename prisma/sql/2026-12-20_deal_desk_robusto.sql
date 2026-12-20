-- Deal Desk robusto + comissões pelos badges (aplicar no Supabase SQL Editor). Aditivo e idempotente.
-- 1) Reserva do Closer na mesa. 2) Exclusividade (horas) e capacidade por badge.
-- 3) Badges viram o modelo padrão de comissão: ligados em todas as empresas e nas novas.
-- 4) Mesas aprovadas antes disso ficam congeladas na regra antiga (20% e 70/30): o passado não muda.

ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "claimedAt" TIMESTAMP(3);
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "claimExpiresAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "deals_status_claimExpiresAt_idx" ON "deals"("status","claimExpiresAt");

ALTER TABLE "badge_config" ADD COLUMN IF NOT EXISTS "claimHours" INTEGER NOT NULL DEFAULT 72;
ALTER TABLE "badge_tiers" ADD COLUMN IF NOT EXISTS "maxActiveDeals" INTEGER NOT NULL DEFAULT 3;
UPDATE "badge_tiers" SET "maxActiveDeals" = CASE "level" WHEN 1 THEN 3 WHEN 2 THEN 5 WHEN 3 THEN 8 ELSE 12 END
  WHERE "side" = 'CLOSER' AND "maxActiveDeals" = 3 AND "level" > 1;

ALTER TABLE "organizations" ALTER COLUMN "enabledModules" SET DEFAULT ARRAY['deal-desk','badges']::text[];
UPDATE "organizations" SET "enabledModules" = array_append("enabledModules", 'badges')
  WHERE NOT ('badges' = ANY("enabledModules"));

-- Closer que já estava negociando mantém a mesa por 72h.
UPDATE "deals" SET "claimedAt" = now(), "claimExpiresAt" = now() + interval '72 hours'
  WHERE "status" = 'IN_NEGOTIATION' AND "closerId" IS NOT NULL AND "claimExpiresAt" IS NULL;

UPDATE "deals" SET "approvedAt" = "updatedAt" WHERE "status" = 'APPROVED' AND "approvedAt" IS NULL;

INSERT INTO "deal_fee_snapshots" ("id","dealId","badgesApplied","savingValue","feePct","closerSharePct","platformSharePct","feeValue","closerValue","platformValue","marginAdjusted","log")
SELECT gen_random_uuid()::text, d."id", false, GREATEST(COALESCE(d."savingValue",0),0), 20, 70, 30,
       round((GREATEST(COALESCE(d."savingValue",0),0) * 0.20)::numeric, 2),
       round((GREATEST(COALESCE(d."savingValue",0),0) * 0.14)::numeric, 2),
       round((GREATEST(COALESCE(d."savingValue",0),0) * 0.06)::numeric, 2),
       false, 'Mesa aprovada antes dos badges: regra antiga congelada.'
FROM "deals" d
WHERE d."status" = 'APPROVED' AND NOT EXISTS (SELECT 1 FROM "deal_fee_snapshots" s WHERE s."dealId" = d."id");
