CREATE TABLE "NanoDeposit" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id"),
  "block" TEXT NOT NULL UNIQUE,
  "amountRaw" TEXT NOT NULL CHECK ("amountRaw" ~ '^[1-9][0-9]{0,38}$'),
  "creditedCents" BIGINT NOT NULL CHECK ("creditedCents" >= 0),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "NanoDeposit_userId_idx" ON "NanoDeposit" ("userId");
