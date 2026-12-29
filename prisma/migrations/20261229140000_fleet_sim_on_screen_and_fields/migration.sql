-- Fleet refactor: o SIM 4G passa da viatura para o ecrã (a caixa LED), carrier
-- tipado como enum e campos operacionais em Vehicle/Screen/SimCard.
-- Ordem segura (zero perda de dados):
--   1) colunas novas em Screen;
--   2) cópia Vehicle.simCardId -> Screen.simCardId;
--   3) conversão de SimCard.carrier para o enum;
--   4) só então remove Vehicle.simCardId.

-- CreateEnum
CREATE TYPE "SimCarrier" AS ENUM ('UNITEL', 'AFRICELL', 'MOVICEL', 'OTHER');

-- DropForeignKey
ALTER TABLE "Vehicle" DROP CONSTRAINT "Vehicle_simCardId_fkey";

-- DropIndex
DROP INDEX "Vehicle_simCardId_key";

-- AlterTable (Screen: delta completo excepto a FK/unique, criados após a cópia)
ALTER TABLE "Screen" ADD COLUMN     "authTokenHash" TEXT,
ADD COLUMN     "brightness" INTEGER,
ADD COLUMN     "freeStorageMb" INTEGER,
ADD COLUMN     "hasGps" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "height" INTEGER NOT NULL DEFAULT 80,
ADD COLUMN     "installedAt" TIMESTAMP(3),
ADD COLUMN     "lastError" TEXT,
ADD COLUMN     "lastSyncAt" TIMESTAMP(3),
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "simCardId" UUID,
ADD COLUMN     "temperatureC" DOUBLE PRECISION,
ADD COLUMN     "width" INTEGER NOT NULL DEFAULT 240;

-- Data migration: copia os vínculos existentes ANTES de remover a coluna da
-- viatura. Viaturas com SIM mas sem ecrã ficam com o SIM não-associado em
-- SimCard (a linha não se perde; apenas deixa de estar ligada).
UPDATE "Screen" s
SET "simCardId" = v."simCardId"
FROM "Vehicle" v
WHERE s."vehicleId" = v."id"
  AND v."simCardId" IS NOT NULL;

-- AlterTable (SimCard: campos do plano)
ALTER TABLE "SimCard" ADD COLUMN     "dataUsedMb" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lastTopUpAt" TIMESTAMP(3),
ADD COLUMN     "monthlyCostCents" INTEGER,
ADD COLUMN     "monthlyDataLimitMb" INTEGER,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "planExpiresAt" TIMESTAMP(3),
ADD COLUMN     "planName" TEXT;

-- Converte carrier TEXT -> SimCarrier mapeando caixa/valores conhecidos.
-- (Não usar "WHEN NULL": nunca faz match em CASE; o guarda é o WHEN inicial.)
ALTER TABLE "SimCard"
ALTER COLUMN "carrier" TYPE "SimCarrier"
USING (
  CASE
    WHEN "carrier" IS NULL OR TRIM("carrier") = '' THEN NULL
    WHEN UPPER(TRIM("carrier")) = 'UNITEL' THEN 'UNITEL'::"SimCarrier"
    WHEN UPPER(TRIM("carrier")) = 'AFRICELL' THEN 'AFRICELL'::"SimCarrier"
    WHEN UPPER(TRIM("carrier")) = 'MOVICEL' THEN 'MOVICEL'::"SimCarrier"
    ELSE 'OTHER'::"SimCarrier"
  END
);

-- AlterTable (Vehicle: remove o SIM, adiciona campos operacionais)
ALTER TABLE "Vehicle" DROP COLUMN "simCardId",
ADD COLUMN     "driverName" TEXT,
ADD COLUMN     "driverPhone" TEXT,
ADD COLUMN     "fleetCode" TEXT,
ADD COLUMN     "installedAt" TIMESTAMP(3),
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "routeLabel" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Screen_simCardId_key" ON "Screen"("simCardId");

-- CreateIndex
CREATE INDEX "Screen_lastHeartbeatAt_idx" ON "Screen"("lastHeartbeatAt");

-- CreateIndex
CREATE INDEX "SimCard_planExpiresAt_idx" ON "SimCard"("planExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_fleetCode_key" ON "Vehicle"("fleetCode");

-- AddForeignKey
ALTER TABLE "Screen" ADD CONSTRAINT "Screen_simCardId_fkey" FOREIGN KEY ("simCardId") REFERENCES "SimCard"("id") ON DELETE SET NULL ON UPDATE CASCADE;
