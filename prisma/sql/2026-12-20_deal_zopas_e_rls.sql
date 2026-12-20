-- Aplicado manualmente no Supabase (SQL Editor) em 2026-12-20.
-- 1) Tabela da ZOPA, equivalente ao `prisma db push` do modelo DealZopa.
-- 2) RLS ligado em todas as tabelas do schema public: bloqueia a API pública do
--    Supabase (chave anon, que vai para o navegador). O app acessa o banco pelo
--    Prisma com o usuário postgres (BYPASSRLS), que não é afetado.
-- Para desfazer o RLS de uma tabela: ALTER TABLE <tabela> DISABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE TYPE "DealSide" AS ENUM ('BUY', 'SELL');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "deal_zopas" (
  "id" TEXT NOT NULL,
  "dealId" TEXT NOT NULL,
  "side" "DealSide" NOT NULL DEFAULT 'BUY',
  "currency" TEXT NOT NULL DEFAULT 'BRL',
  "reservationPrice" DOUBLE PRECISION NOT NULL,
  "targetPrice" DOUBLE PRECISION NOT NULL,
  "batnaPrice" DOUBLE PRECISION,
  "batnaDescription" TEXT,
  "counterpartEstimate" DOUBLE PRECISION,
  "estimateSource" TEXT NOT NULL DEFAULT 'MANUAL',
  "costBreakdownId" TEXT,
  "minMarginPct" DOUBLE PRECISION,
  "hasZopa" BOOLEAN NOT NULL DEFAULT false,
  "zopaLow" DOUBLE PRECISION,
  "zopaHigh" DOUBLE PRECISION,
  "openingPrice" DOUBLE PRECISION NOT NULL,
  "walkAwayPrice" DOUBLE PRECISION NOT NULL,
  "confidence" TEXT NOT NULL,
  "concessionJson" TEXT NOT NULL DEFAULT '[]',
  "insightsJson" TEXT NOT NULL DEFAULT '[]',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "deal_zopas_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "deal_zopas_dealId_key" ON "deal_zopas"("dealId");

DO $$ BEGIN
  ALTER TABLE "deal_zopas" ADD CONSTRAINT "deal_zopas_dealId_fkey"
    FOREIGN KEY ("dealId") REFERENCES "deals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "affiliate_products"      ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cost_breakdowns"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE "deal_zopas"              ENABLE ROW LEVEL SECURITY;
ALTER TABLE "deals"                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE "news_article_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "news_articles"           ENABLE ROW LEVEL SECURITY;
ALTER TABLE "news_categories"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE "organizations"           ENABLE ROW LEVEL SECURITY;
ALTER TABLE "users"                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE "users_on_organizations"  ENABLE ROW LEVEL SECURITY;
