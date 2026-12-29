-- Sincroniza o Neon com prisma/schema.prisma. Idempotente: pode rodar mais de uma vez.
-- Rode no SQL Editor do Neon (ou psql) ANTES do deploy.

-- RoleInvite: fluxo de aprovação de convite da equipe
ALTER TABLE "RoleInvite" ADD COLUMN IF NOT EXISTS "status" text NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE "RoleInvite" ADD COLUMN IF NOT EXISTS "failedAttempts" integer NOT NULL DEFAULT 0;
ALTER TABLE "RoleInvite" ADD COLUMN IF NOT EXISTS "requestedByCustomerId" text;
ALTER TABLE "RoleInvite" ADD COLUMN IF NOT EXISTS "requestedAt" timestamp(3);
ALTER TABLE "RoleInvite" ADD COLUMN IF NOT EXISTS "selectedBarberId" text;
CREATE INDEX IF NOT EXISTS "RoleInvite_status_targetRole_requestedAt_idx" ON "RoleInvite"("status", "targetRole", "requestedAt");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RoleInvite_requestedByCustomerId_fkey') THEN
    ALTER TABLE "RoleInvite" ADD CONSTRAINT "RoleInvite_requestedByCustomerId_fkey" FOREIGN KEY ("requestedByCustomerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RoleInvite_selectedBarberId_fkey') THEN
    ALTER TABLE "RoleInvite" ADD CONSTRAINT "RoleInvite_selectedBarberId_fkey" FOREIGN KEY ("selectedBarberId") REFERENCES "Barber"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- PaymentTransaction: quem pagou (necessário para ativar o plano VIP na confirmação)
ALTER TABLE "PaymentTransaction" ADD COLUMN IF NOT EXISTS "customerId" text;
CREATE INDEX IF NOT EXISTS "PaymentTransaction_customerId_idx" ON "PaymentTransaction"("customerId");
