BEGIN;
CREATE TABLE "Organization" (
  "id" SERIAL PRIMARY KEY, "name" TEXT NOT NULL, "code" TEXT NOT NULL
);
CREATE UNIQUE INDEX "Organization_code_key" ON "Organization"("code");
-- Keep the original installation together. Never auto-promote an existing user.
INSERT INTO "Organization" ("name","code")
VALUES ('Original MessHall', upper(replace(gen_random_uuid()::text, '-', '')));
ALTER TABLE "Student" ADD COLUMN "organizationId" INTEGER;
UPDATE "Student" SET "organizationId" = 1;
ALTER TABLE "Student" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "Student" ADD CONSTRAINT "Student_organizationId_fkey"
 FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Batch" ADD COLUMN "organizationId" INTEGER;
UPDATE "Batch" SET "organizationId" = 1;
ALTER TABLE "Batch" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "Batch" ADD CONSTRAINT "Batch_organizationId_fkey"
 FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
DROP INDEX "Student_email_key";
CREATE UNIQUE INDEX "Student_organizationId_email_key" ON "Student"("organizationId","email");
COMMIT;
