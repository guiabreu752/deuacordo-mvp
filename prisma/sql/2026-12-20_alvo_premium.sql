-- Já aplicado junto com a migração da disputa. Closers a partir do nível 3 (Ouro) veem o alvo da empresa.
ALTER TABLE "badge_config" ADD COLUMN IF NOT EXISTS "targetVisibleFromLevel" INTEGER NOT NULL DEFAULT 3;
