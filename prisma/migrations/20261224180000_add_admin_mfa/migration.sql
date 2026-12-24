-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ActivityAction" ADD VALUE 'MFA_SET_UP';
ALTER TYPE "ActivityAction" ADD VALUE 'MFA_PHONE_CHANGED';
ALTER TYPE "ActivityAction" ADD VALUE 'MFA_CODES_RENEWED';
ALTER TYPE "ActivityAction" ADD VALUE 'MFA_CODE_USED';
ALTER TYPE "ActivityAction" ADD VALUE 'MFA_LOCKED';
ALTER TYPE "ActivityAction" ADD VALUE 'MFA_RESET';

-- AlterEnum
ALTER TYPE "VerificationPurpose" ADD VALUE 'ADMIN_LOGIN';

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "mfaVerifiedAt" TIMESTAMPTZ;

-- CreateTable
CREATE TABLE "mfa_credentials" (
    "userId" UUID NOT NULL,
    "secret" TEXT,
    "pendingSecret" TEXT,
    "pendingExpiresAt" TIMESTAMPTZ,
    "confirmedAt" TIMESTAMPTZ,
    "lastUsedStep" INTEGER NOT NULL DEFAULT 0,
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ,

    CONSTRAINT "mfa_credentials_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "mfa_recovery_codes" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "codeHash" TEXT NOT NULL,
    "usedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mfa_recovery_codes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mfa_recovery_codes_userId_codeHash_key" ON "mfa_recovery_codes"("userId", "codeHash");

-- AddForeignKey
ALTER TABLE "mfa_credentials" ADD CONSTRAINT "mfa_credentials_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mfa_recovery_codes" ADD CONSTRAINT "mfa_recovery_codes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

