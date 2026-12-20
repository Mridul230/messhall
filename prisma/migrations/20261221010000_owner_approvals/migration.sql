ALTER TABLE "Organization" ADD COLUMN "approvalId" TEXT;
CREATE UNIQUE INDEX "Organization_approvalId_key" ON "Organization"("approvalId");
