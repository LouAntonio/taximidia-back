-- AlterTable
ALTER TABLE "public"."Organization"
ADD COLUMN "logoKey" TEXT;

-- CreateIndex
CREATE INDEX "Organization_logoKey_idx" ON "public"."Organization"("logoKey");
