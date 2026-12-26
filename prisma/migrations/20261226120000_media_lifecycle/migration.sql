-- AlterTable
ALTER TABLE "Creative" ADD COLUMN     "confirmedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Creative_rawStorageKey_idx" ON "Creative"("rawStorageKey");

-- CreateIndex
CREATE INDEX "Creative_thumbnailKey_idx" ON "Creative"("thumbnailKey");

-- CreateIndex
CREATE INDEX "Creative_processingStatus_updatedAt_idx" ON "Creative"("processingStatus", "updatedAt");

-- CreateIndex
CREATE INDEX "Creative_deletedAt_updatedAt_idx" ON "Creative"("deletedAt", "updatedAt");

-- Backfill: criativos já prontos ganham confirmedAt a partir da última actualização.
UPDATE "Creative" SET "confirmedAt" = "updatedAt" WHERE "processingStatus" = 'READY' AND "confirmedAt" IS NULL;
