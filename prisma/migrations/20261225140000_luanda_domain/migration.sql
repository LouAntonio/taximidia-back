-- CreateEnum
CREATE TYPE "CreativeProcessingStatus" AS ENUM ('UPLOADING', 'PROCESSING', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "CampaignVehicleSyncStatus" AS ENUM ('PENDING', 'SYNCED', 'FAILED', 'STALE');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('MCX_EXPRESS', 'IBAN_TRANSFER');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'CONFIRMED', 'FAILED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('CAMPAIGN_REVIEW', 'CREATIVE_REVIEW', 'PAYMENT', 'FLEET_ALERT', 'SYSTEM');

-- DropForeignKey
ALTER TABLE "Screen" DROP CONSTRAINT "Screen_vehicleId_fkey";

-- AlterTable
ALTER TABLE "Screen" ALTER COLUMN "vehicleId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Zone" ADD COLUMN     "colorHex" TEXT,
ADD COLUMN     "dailyPriceCents" INTEGER,
ADD COLUMN     "geojson" JSONB,
ALTER COLUMN "city" SET DEFAULT 'Luanda';

-- AlterTable
ALTER TABLE "Creative" ADD COLUMN     "cropConfigJson" JSONB,
ADD COLUMN     "fileMd5" TEXT,
ADD COLUMN     "fileSizeBytes" INTEGER,
ADD COLUMN     "height" INTEGER NOT NULL DEFAULT 80,
ADD COLUMN     "processingError" TEXT,
ADD COLUMN     "processingStatus" "CreativeProcessingStatus" NOT NULL DEFAULT 'UPLOADING',
ADD COLUMN     "rawStorageKey" TEXT,
ADD COLUMN     "readyStorageKey" TEXT,
ADD COLUMN     "thumbnailKey" TEXT,
ADD COLUMN     "width" INTEGER NOT NULL DEFAULT 240;

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "allowedDays" JSONB,
ADD COLUMN     "slotDurationSec" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "timeWindows" JSONB,
ALTER COLUMN "currency" SET DEFAULT 'AOA';

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "pdfUrl" TEXT,
ALTER COLUMN "currency" SET DEFAULT 'AOA';

-- AlterTable
ALTER TABLE "Payout" ALTER COLUMN "currency" SET DEFAULT 'AOA';

-- CreateTable
CREATE TABLE "VehicleZone" (
    "vehicleId" UUID NOT NULL,
    "zoneId" UUID NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VehicleZone_pkey" PRIMARY KEY ("vehicleId","zoneId")
);

-- CreateTable
CREATE TABLE "CampaignVehicle" (
    "campaignId" UUID NOT NULL,
    "vehicleId" UUID NOT NULL,
    "screenId" UUID,
    "huiduProgramUuid" TEXT,
    "syncStatus" "CampaignVehicleSyncStatus" NOT NULL DEFAULT 'PENDING',
    "lastSyncAttemptAt" TIMESTAMP(3),
    "syncedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CampaignVehicle_pkey" PRIMARY KEY ("campaignId","vehicleId")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'AOA',
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "mcxEntity" TEXT,
    "mcxReference" TEXT,
    "gatewayTxId" TEXT,
    "gatewayPayload" JSONB,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceSyncLog" (
    "id" UUID NOT NULL,
    "correlationId" TEXT NOT NULL,
    "vehicleId" UUID,
    "campaignId" UUID,
    "action" TEXT NOT NULL,
    "fileMd5" TEXT,
    "httpStatus" INTEGER,
    "durationMs" INTEGER,
    "requestJson" JSONB,
    "responseJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeviceSyncLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProofScreenshot" (
    "id" UUID NOT NULL,
    "vehicleId" UUID NOT NULL,
    "campaignId" UUID,
    "correlationId" TEXT,
    "storageKey" TEXT NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProofScreenshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleDailyMetric" (
    "id" UUID NOT NULL,
    "vehicleId" UUID NOT NULL,
    "day" DATE NOT NULL,
    "onlineMinutes" INTEGER NOT NULL DEFAULT 0,
    "activeScreenMinutes" INTEGER NOT NULL DEFAULT 0,
    "impressionsCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VehicleDailyMetric_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "organizationId" UUID,
    "type" "NotificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "link" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VehicleZone_zoneId_idx" ON "VehicleZone"("zoneId");

-- CreateIndex
CREATE INDEX "CampaignVehicle_syncStatus_idx" ON "CampaignVehicle"("syncStatus");

-- CreateIndex
CREATE INDEX "CampaignVehicle_vehicleId_idx" ON "CampaignVehicle"("vehicleId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_gatewayTxId_key" ON "Payment"("gatewayTxId");

-- CreateIndex
CREATE INDEX "Payment_invoiceId_idx" ON "Payment"("invoiceId");

-- CreateIndex
CREATE INDEX "Payment_status_idx" ON "Payment"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_mcxEntity_mcxReference_key" ON "Payment"("mcxEntity", "mcxReference");

-- CreateIndex
CREATE INDEX "DeviceSyncLog_correlationId_idx" ON "DeviceSyncLog"("correlationId");

-- CreateIndex
CREATE INDEX "DeviceSyncLog_vehicleId_createdAt_idx" ON "DeviceSyncLog"("vehicleId", "createdAt");

-- CreateIndex
CREATE INDEX "DeviceSyncLog_campaignId_createdAt_idx" ON "DeviceSyncLog"("campaignId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ProofScreenshot_storageKey_key" ON "ProofScreenshot"("storageKey");

-- CreateIndex
CREATE INDEX "ProofScreenshot_vehicleId_capturedAt_idx" ON "ProofScreenshot"("vehicleId", "capturedAt");

-- CreateIndex
CREATE INDEX "ProofScreenshot_campaignId_capturedAt_idx" ON "ProofScreenshot"("campaignId", "capturedAt");

-- CreateIndex
CREATE INDEX "VehicleDailyMetric_day_idx" ON "VehicleDailyMetric"("day");

-- CreateIndex
CREATE UNIQUE INDEX "VehicleDailyMetric_vehicleId_day_key" ON "VehicleDailyMetric"("vehicleId", "day");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");

-- CreateIndex
CREATE INDEX "Notification_organizationId_createdAt_idx" ON "Notification"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "Creative_fileMd5_processingStatus_idx" ON "Creative"("fileMd5", "processingStatus");

-- CreateIndex
CREATE INDEX "Creative_readyStorageKey_idx" ON "Creative"("readyStorageKey");

-- CreateIndex
CREATE INDEX "Creative_processingStatus_idx" ON "Creative"("processingStatus");

-- AddForeignKey
ALTER TABLE "Screen" ADD CONSTRAINT "Screen_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleZone" ADD CONSTRAINT "VehicleZone_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleZone" ADD CONSTRAINT "VehicleZone_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "Zone"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignVehicle" ADD CONSTRAINT "CampaignVehicle_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignVehicle" ADD CONSTRAINT "CampaignVehicle_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignVehicle" ADD CONSTRAINT "CampaignVehicle_screenId_fkey" FOREIGN KEY ("screenId") REFERENCES "Screen"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceSyncLog" ADD CONSTRAINT "DeviceSyncLog_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceSyncLog" ADD CONSTRAINT "DeviceSyncLog_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProofScreenshot" ADD CONSTRAINT "ProofScreenshot_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProofScreenshot" ADD CONSTRAINT "ProofScreenshot_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleDailyMetric" ADD CONSTRAINT "VehicleDailyMetric_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Alinhamento Angola: moeda por omissão e dados já existentes.
UPDATE "Campaign" SET "currency" = 'AOA' WHERE "currency" = 'EUR';
UPDATE "Invoice" SET "currency" = 'AOA' WHERE "currency" = 'EUR';
UPDATE "Payout" SET "currency" = 'AOA' WHERE "currency" = 'EUR';
UPDATE "Creative" SET "processingStatus" = 'READY' WHERE "processingStatus" = 'UPLOADING';

-- Mantém Zone.geojson sincronizado com boundary (GeoJSON pronto para o Mapbox).
UPDATE "Zone" SET "geojson" = ST_AsGeoJSON("boundary")::jsonb WHERE "boundary" IS NOT NULL;

CREATE OR REPLACE FUNCTION taximidia_sync_zone_geojson()
RETURNS trigger AS $$
BEGIN
	NEW."geojson" := CASE
		WHEN NEW."boundary" IS NULL THEN NULL
		ELSE ST_AsGeoJSON(NEW."boundary")::jsonb
	END;
	RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER zone_geojson_sync
	BEFORE INSERT OR UPDATE OF "boundary" ON "Zone"
	FOR EACH ROW EXECUTE FUNCTION taximidia_sync_zone_geojson();
