-- AlterEnum
ALTER TYPE "CompanyStatus" ADD VALUE 'DEACTIVATED';

-- CreateTable
CREATE TABLE "company_status_changes" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "fromStatus" "CompanyStatus" NOT NULL,
    "toStatus" "CompanyStatus" NOT NULL,
    "reason" TEXT,
    "changedById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_status_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "company_status_changes_companyId_createdAt_idx" ON "company_status_changes"("companyId", "createdAt");

-- AddForeignKey
ALTER TABLE "company_status_changes" ADD CONSTRAINT "company_status_changes_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_status_changes" ADD CONSTRAINT "company_status_changes_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

