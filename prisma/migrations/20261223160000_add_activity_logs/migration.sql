-- CreateEnum
CREATE TYPE "ActivityAction" AS ENUM ('LOGGED_IN', 'DRIVER_ADDED', 'DRIVER_EDITED', 'DRIVER_ACTIVATED', 'DRIVER_DEACTIVATED', 'COMPANY_ADDED', 'COMPANY_EDITED', 'COMPANY_SUSPENDED', 'COMPANY_DEACTIVATED', 'COMPANY_REACTIVATED', 'PACKAGE_ADDED', 'PACKAGE_EDITED', 'PACKAGE_TURNED_ON', 'PACKAGE_TURNED_OFF', 'SUBSCRIPTION_STARTED', 'SUBSCRIPTION_EXTENDED', 'SUBSCRIPTION_PAUSED', 'SUBSCRIPTION_RESUMED', 'SUBSCRIPTION_CANCELLED');

-- CreateTable
CREATE TABLE "activity_logs" (
    "id" UUID NOT NULL,
    "action" "ActivityAction" NOT NULL,
    "actorId" UUID NOT NULL,
    "companyId" UUID,
    "targetName" TEXT,
    "detail" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "activity_logs_companyId_createdAt_idx" ON "activity_logs"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "activity_logs_createdAt_idx" ON "activity_logs"("createdAt");

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
