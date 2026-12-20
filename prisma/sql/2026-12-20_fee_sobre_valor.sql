-- Fee passa a ser % do VALOR DO ACORDO (preço negociado x quantidade), pago na plataforma.
-- Aplicar junto com o deploy do PR "fee sobre o valor do acordo". Snapshots antigos não mudam.

ALTER TABLE "deal_fee_snapshots" ADD COLUMN IF NOT EXISTS "dealValue" DOUBLE PRECISION;
ALTER TABLE "deal_fee_snapshots" ADD COLUMN IF NOT EXISTS "feeBase" TEXT NOT NULL DEFAULT 'SAVING';

ALTER TABLE "badge_config" ALTER COLUMN "metric" SET DEFAULT 'CLOSED_VALUE';
ALTER TABLE "badge_config" ALTER COLUMN "feeFloorPct" SET DEFAULT 1.5;
ALTER TABLE "badge_config" ALTER COLUMN "platformMinTakePct" SET DEFAULT 0.35;
UPDATE "badge_config" SET "metric" = 'CLOSED_VALUE', "feeFloorPct" = 1.5, "platformMinTakePct" = 0.35 WHERE "id" = 'global';

UPDATE "badge_tiers" SET "feePct" = CASE "level" WHEN 1 THEN 3 WHEN 2 THEN 2.5 WHEN 3 THEN 2 ELSE 1.5 END WHERE "side" = 'COMPANY';

-- As tabelas antigas de Pulse e Academy (affiliate_products, news_*) ficam no banco, sem uso.
