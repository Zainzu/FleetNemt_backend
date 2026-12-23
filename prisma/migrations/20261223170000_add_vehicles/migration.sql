-- AlterEnum
ALTER TYPE "ActivityAction" ADD VALUE 'VEHICLE_ADDED';
ALTER TYPE "ActivityAction" ADD VALUE 'VEHICLE_EDITED';
ALTER TYPE "ActivityAction" ADD VALUE 'VEHICLE_ACTIVATED';
ALTER TYPE "ActivityAction" ADD VALUE 'VEHICLE_IN_MAINTENANCE';
ALTER TYPE "ActivityAction" ADD VALUE 'VEHICLE_DEACTIVATED';
ALTER TYPE "ActivityAction" ADD VALUE 'VEHICLE_ASSIGNED';
ALTER TYPE "ActivityAction" ADD VALUE 'VEHICLE_UNASSIGNED';

-- CreateEnum
CREATE TYPE "VehicleStatus" AS ENUM ('ACTIVE', 'IN_MAINTENANCE', 'INACTIVE');

-- CreateTable
CREATE TABLE "vehicles" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "plateNumber" TEXT NOT NULL,
    "make" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "status" "VehicleStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_assignments" (
    "id" UUID NOT NULL,
    "vehicleId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "startedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMPTZ,

    CONSTRAINT "vehicle_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "vehicles_companyId_idx" ON "vehicles"("companyId");

-- CreateIndex
CREATE INDEX "vehicle_assignments_vehicleId_idx" ON "vehicle_assignments"("vehicleId");

-- CreateIndex
CREATE INDEX "vehicle_assignments_driverId_idx" ON "vehicle_assignments"("driverId");

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_assignments" ADD CONSTRAINT "vehicle_assignments_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_assignments" ADD CONSTRAINT "vehicle_assignments_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Not expressible in the Prisma schema:

-- One plate per company: "ABC 123", "abc-123" and "ABC123" are the same plate.
CREATE UNIQUE INDEX "vehicles_company_plate_key" ON "vehicles" ("companyId", UPPER(REPLACE(REPLACE("plateNumber", ' ', ''), '-', '')));

-- One driver per vehicle and one vehicle per driver at a time.
CREATE UNIQUE INDEX "vehicle_assignments_one_driver_key" ON "vehicle_assignments" ("vehicleId") WHERE "endedAt" IS NULL;
CREATE UNIQUE INDEX "vehicle_assignments_one_vehicle_key" ON "vehicle_assignments" ("driverId") WHERE "endedAt" IS NULL;
