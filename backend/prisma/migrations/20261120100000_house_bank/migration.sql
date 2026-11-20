-- AlterTable
ALTER TABLE "GameSession" ADD COLUMN     "bankReserve" BIGINT NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "HouseBank" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "prizePool" BIGINT NOT NULL DEFAULT 0,
    "reserved" BIGINT NOT NULL DEFAULT 0,
    "retained" BIGINT NOT NULL DEFAULT 0,
    "jackpotPot" BIGINT NOT NULL DEFAULT 0,
    "gameResult" BIGINT NOT NULL DEFAULT 0,
    "peakResult" BIGINT NOT NULL DEFAULT 0,
    "retainPercent" INTEGER NOT NULL DEFAULT 40,
    "maxRoundPercent" INTEGER NOT NULL DEFAULT 25,
    "totalStaked" BIGINT NOT NULL DEFAULT 0,
    "totalPaid" BIGINT NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HouseBank_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankEntry" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" BIGINT NOT NULL DEFAULT 0,
    "poolAfter" BIGINT NOT NULL,
    "retainedAfter" BIGINT NOT NULL,
    "actor" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BankEntry_createdAt_idx" ON "BankEntry"("createdAt");

