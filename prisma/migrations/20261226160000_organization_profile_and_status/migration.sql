-- AlterTable
ALTER TABLE "public"."Organization"
ADD COLUMN "billingEmail" TEXT,
ADD COLUMN "phone" TEXT,
ADD COLUMN "taxId" TEXT,
ADD COLUMN "address" TEXT,
ADD COLUMN "city" TEXT,
ADD COLUMN "country" TEXT DEFAULT 'AO',
ADD COLUMN "profile" JSONB,
ADD COLUMN "onboardingCompletedAt" TIMESTAMP(3),
ADD COLUMN "suspendedAt" TIMESTAMP(3),
ADD COLUMN "suspensionReason" TEXT,
ADD COLUMN "deletedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Organization_type_deletedAt_idx" ON "public"."Organization"("type", "deletedAt");

-- CreateIndex
CREATE INDEX "Organization_suspendedAt_idx" ON "public"."Organization"("suspendedAt");
