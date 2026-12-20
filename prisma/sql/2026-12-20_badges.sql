-- Aplicar no Supabase (SQL Editor). Tudo aditivo. O módulo "badges" fica desligado por padrão
-- (organizations.enabledModules não inclui "badges"), então nada muda no comportamento atual.
-- RLS ligado nas tabelas novas (o app usa Prisma como postgres, que ignora RLS).

DO $$ BEGIN CREATE TYPE "BadgeSide" AS ENUM ('COMPANY','CLOSER'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "BadgeMetric" AS ENUM ('SAVING','CLOSED_VALUE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "closerId" TEXT;
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "deals_closerId_idx" ON "deals"("closerId");
DO $$ BEGIN
  ALTER TABLE "deals" ADD CONSTRAINT "deals_closerId_fkey" FOREIGN KEY ("closerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "badge_config" (
  "id" TEXT NOT NULL DEFAULT 'global',
  "metric" "BadgeMetric" NOT NULL DEFAULT 'SAVING',
  "windowMonths" INTEGER NOT NULL DEFAULT 12,
  "graceDays" INTEGER NOT NULL DEFAULT 30,
  "feeFloorPct" DOUBLE PRECISION NOT NULL DEFAULT 25,
  "platformMinTakePct" DOUBLE PRECISION NOT NULL DEFAULT 6,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "badge_config_pkey" PRIMARY KEY ("id")
);
INSERT INTO "badge_config" ("id") VALUES ('global') ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS "badge_tiers" (
  "id" TEXT NOT NULL,
  "side" "BadgeSide" NOT NULL,
  "level" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "minSaving" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "minClosedValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "minActivityValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "feePct" DOUBLE PRECISION,
  "closerSharePct" DOUBLE PRECISION,
  CONSTRAINT "badge_tiers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "badge_tiers_side_level_key" ON "badge_tiers"("side","level");
-- Valores iniciais (editáveis). Limites CLOSED_VALUE do closer e atividades mínimas são sugestões a confirmar.
INSERT INTO "badge_tiers" ("id","side","level","name","minSaving","minClosedValue","minActivityValue","feePct","closerSharePct") VALUES
  ('tier_company_1','COMPANY',1,'Bronze',0,0,0,40,NULL),
  ('tier_company_2','COMPANY',2,'Prata',250000,3000000,1000000,35,NULL),
  ('tier_company_3','COMPANY',3,'Ouro',1000000,12000000,4000000,30,NULL),
  ('tier_company_4','COMPANY',4,'Diamante',5000000,60000000,20000000,25,NULL),
  ('tier_closer_1','CLOSER',1,'Bronze',0,0,0,NULL,60),
  ('tier_closer_2','CLOSER',2,'Prata',500000,6000000,2000000,NULL,65),
  ('tier_closer_3','CLOSER',3,'Ouro',2000000,24000000,8000000,NULL,70),
  ('tier_closer_4','CLOSER',4,'Diamante',8000000,96000000,32000000,NULL,75)
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS "user_badges" (
  "id" TEXT NOT NULL,
  "side" "BadgeSide" NOT NULL,
  "organizationId" TEXT,
  "userId" TEXT,
  "level" INTEGER NOT NULL DEFAULT 1,
  "graceStartedAt" TIMESTAMP(3),
  "maxLevel" INTEGER NOT NULL DEFAULT 1,
  "maxLevelAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_badges_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "user_badges_one_subject" CHECK (("organizationId" IS NOT NULL) <> ("userId" IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS "user_badges_organizationId_key" ON "user_badges"("organizationId");
CREATE UNIQUE INDEX IF NOT EXISTS "user_badges_userId_key" ON "user_badges"("userId");
DO $$ BEGIN
  ALTER TABLE "user_badges" ADD CONSTRAINT "user_badges_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "user_badges" ADD CONSTRAINT "user_badges_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "badge_history" (
  "id" TEXT NOT NULL,
  "side" "BadgeSide" NOT NULL,
  "organizationId" TEXT,
  "userId" TEXT,
  "fromLevel" INTEGER,
  "toLevel" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "metric" "BadgeMetric" NOT NULL,
  "metricValue" DOUBLE PRECISION NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "badge_history_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "badge_history_organizationId_createdAt_idx" ON "badge_history"("organizationId","createdAt");
CREATE INDEX IF NOT EXISTS "badge_history_userId_createdAt_idx" ON "badge_history"("userId","createdAt");
DO $$ BEGIN
  ALTER TABLE "badge_history" ADD CONSTRAINT "badge_history_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "badge_history" ADD CONSTRAINT "badge_history_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "deal_fee_snapshots" (
  "id" TEXT NOT NULL,
  "dealId" TEXT NOT NULL,
  "badgesApplied" BOOLEAN NOT NULL,
  "companyLevel" INTEGER,
  "companyBadge" TEXT,
  "closerLevel" INTEGER,
  "closerBadge" TEXT,
  "savingValue" DOUBLE PRECISION NOT NULL,
  "feePct" DOUBLE PRECISION NOT NULL,
  "closerSharePct" DOUBLE PRECISION NOT NULL,
  "platformSharePct" DOUBLE PRECISION NOT NULL,
  "feeValue" DOUBLE PRECISION NOT NULL,
  "closerValue" DOUBLE PRECISION NOT NULL,
  "platformValue" DOUBLE PRECISION NOT NULL,
  "marginAdjusted" BOOLEAN NOT NULL DEFAULT false,
  "log" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "deal_fee_snapshots_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "deal_fee_snapshots_dealId_key" ON "deal_fee_snapshots"("dealId");
DO $$ BEGIN
  ALTER TABLE "deal_fee_snapshots" ADD CONSTRAINT "deal_fee_snapshots_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "deals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Imutabilidade: o snapshot não pode ser alterado nem apagado diretamente (só some junto com a mesa, via cascade).
CREATE OR REPLACE FUNCTION deal_fee_snapshots_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'deal_fee_snapshots é imutável';
  END IF;
  IF TG_OP = 'DELETE' AND EXISTS (SELECT 1 FROM "deals" WHERE "id" = OLD."dealId") THEN
    RAISE EXCEPTION 'deal_fee_snapshots é imutável';
  END IF;
  RETURN OLD;
END; $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS deal_fee_snapshots_no_change ON "deal_fee_snapshots";
CREATE TRIGGER deal_fee_snapshots_no_change BEFORE UPDATE OR DELETE ON "deal_fee_snapshots"
  FOR EACH ROW EXECUTE FUNCTION deal_fee_snapshots_immutable();

CREATE TABLE IF NOT EXISTS "notifications" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "readAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "notifications_userId_createdAt_idx" ON "notifications"("userId","createdAt");
DO $$ BEGIN
  ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "badge_config" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "badge_tiers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_badges" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "badge_history" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "deal_fee_snapshots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
