-- CreateTable
CREATE TABLE "company_packages" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "packageId" UUID NOT NULL,
    "packageName" TEXT NOT NULL,
    "maxDrivers" INTEGER NOT NULL,
    "durationDays" INTEGER NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "startsAt" TIMESTAMPTZ NOT NULL,
    "endsAt" TIMESTAMPTZ NOT NULL,
    "isCurrent" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_packages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "company_packages_companyId_idx" ON "company_packages"("companyId");

-- AddForeignKey
ALTER TABLE "company_packages" ADD CONSTRAINT "company_packages_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_packages" ADD CONSTRAINT "company_packages_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Hand-written: a company can have only one current package.
CREATE UNIQUE INDEX "company_packages_one_current_key" ON "company_packages" ("companyId") WHERE "isCurrent";
