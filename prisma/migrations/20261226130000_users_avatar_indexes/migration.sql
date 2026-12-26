-- AlterTable
ALTER TABLE "User" ADD COLUMN     "avatarKey" TEXT;

-- CreateIndex
CREATE INDEX "User_deletedAt_role_idx" ON "User"("deletedAt", "role");

-- CreateIndex
CREATE INDEX "User_avatarKey_idx" ON "User"("avatarKey");

-- CreateIndex
CREATE INDEX "Session_userId_expiresAt_idx" ON "Session"("userId", "expiresAt");
