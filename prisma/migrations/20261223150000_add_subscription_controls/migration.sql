-- CreateEnum
CREATE TYPE "PackageAction" AS ENUM ('ACTIVATED', 'EXTENDED', 'PAUSED', 'RESUMED', 'CANCELLED');

-- AlterTable
ALTER TABLE "company_packages" ADD COLUMN     "cancelledAt" TIMESTAMPTZ,
ADD COLUMN     "pausedAt" TIMESTAMPTZ;

-- CreateTable
CREATE TABLE "company_package_changes" (
    "id" UUID NOT NULL,
    "companyPackageId" UUID NOT NULL,
    "action" "PackageAction" NOT NULL,
    "days" INTEGER,
    "endsAt" TIMESTAMPTZ NOT NULL,
    "reason" TEXT,
    "changedById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_package_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "company_package_changes_companyPackageId_idx" ON "company_package_changes"("companyPackageId");

-- AddForeignKey
ALTER TABLE "company_package_changes" ADD CONSTRAINT "company_package_changes_companyPackageId_fkey" FOREIGN KEY ("companyPackageId") REFERENCES "company_packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_package_changes" ADD CONSTRAINT "company_package_changes_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
