ALTER TABLE "GameSession" ADD COLUMN "resolveAt" TIMESTAMP(3);
CREATE INDEX "GameSession_gameType_status_resolveAt_idx" ON "GameSession"("gameType", "status", "resolveAt");
