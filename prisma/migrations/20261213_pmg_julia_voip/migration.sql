-- Aditiva e independente. Aplicar somente no banco PMG, antes do deploy.
BEGIN;
CREATE TABLE "pmg_voip_campaigns" (
 "id" TEXT PRIMARY KEY, "company_id" UUID NOT NULL, "user_id" UUID NOT NULL,
 "name" TEXT NOT NULL, "archived" BOOLEAN NOT NULL DEFAULT false,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "pmg_voip_contacts" (
 "id" TEXT PRIMARY KEY, "campaignId" TEXT NOT NULL REFERENCES "pmg_voip_campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "name" TEXT NOT NULL, "phone" TEXT NOT NULL, "position" INTEGER NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'PENDING', "attempts" INTEGER NOT NULL DEFAULT 0, "nextCallAt" TIMESTAMP(3)
);
CREATE TABLE "pmg_voip_calls" (
 "id" TEXT PRIMARY KEY, "requestId" TEXT NOT NULL, "company_id" UUID NOT NULL, "user_id" UUID NOT NULL,
 "campaignId" TEXT NOT NULL REFERENCES "pmg_voip_campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "contactId" TEXT NOT NULL REFERENCES "pmg_voip_contacts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "phone" TEXT NOT NULL, "ramal" TEXT NOT NULL, "state" TEXT NOT NULL DEFAULT 'RESERVED',
 "result" TEXT, "notes" TEXT, "responsibleName" TEXT, "whatsapp" TEXT, "durationSeconds" INTEGER,
 "history" JSONB, "handoffState" TEXT, "handoffActivityId" UUID, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "finishedAt" TIMESTAMP(3)
);
CREATE INDEX "pmg_voip_campaigns_company_id_user_id_createdAt_idx" ON "pmg_voip_campaigns"("company_id","user_id","createdAt");
CREATE UNIQUE INDEX "pmg_voip_contacts_campaignId_phone_key" ON "pmg_voip_contacts"("campaignId","phone");
CREATE INDEX "pmg_voip_contacts_campaignId_status_position_idx" ON "pmg_voip_contacts"("campaignId","status","position");
CREATE UNIQUE INDEX "pmg_voip_calls_requestId_key" ON "pmg_voip_calls"("requestId");
CREATE INDEX "pmg_voip_calls_company_id_user_id_createdAt_idx" ON "pmg_voip_calls"("company_id","user_id","createdAt");
CREATE INDEX "pmg_voip_calls_company_id_phone_result_idx" ON "pmg_voip_calls"("company_id","phone","result");
CREATE INDEX "pmg_voip_calls_campaignId_createdAt_idx" ON "pmg_voip_calls"("campaignId","createdAt");
-- Proteção adicional mesmo em caso de erro no código da fila.
CREATE UNIQUE INDEX "pmg_voip_one_active_company" ON "pmg_voip_calls"("company_id") WHERE "state"='RESERVED';
CREATE UNIQUE INDEX "pmg_voip_one_active_user" ON "pmg_voip_calls"("user_id") WHERE "state"='RESERVED';
CREATE UNIQUE INDEX "pmg_voip_one_active_ramal" ON "pmg_voip_calls"("ramal") WHERE "state"='RESERVED';
-- A aplicação usa Prisma server-side; não expor tabelas via API pública Supabase.
ALTER TABLE "pmg_voip_campaigns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pmg_voip_contacts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pmg_voip_calls" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "pmg_voip_campaigns", "pmg_voip_contacts", "pmg_voip_calls" FROM anon, authenticated;
COMMIT;
