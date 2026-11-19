CREATE TABLE "NanoAccount" (
  "index" SERIAL PRIMARY KEY, "userId" TEXT NOT NULL UNIQUE REFERENCES "User"("id"),
  "network" TEXT NOT NULL, "wallet" TEXT NOT NULL, "address" TEXT UNIQUE
);
CREATE TABLE "NanoWithdrawal" (
  "id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL REFERENCES "NanoAccount"("userId"),
  "requestId" TEXT NOT NULL, "source" TEXT NOT NULL, "destination" TEXT NOT NULL,
  "amountRaw" TEXT NOT NULL CHECK ("amountRaw" ~ '^[1-9][0-9]{0,38}$'),
  "block" TEXT UNIQUE, "confirmed" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("userId","requestId")
);
CREATE UNIQUE INDEX "nano_one_unsettled" ON "NanoWithdrawal" ("userId") WHERE NOT "confirmed";
