-- CreateEnum
CREATE TYPE "TripStatus" AS ENUM ('PENDING', 'ASSIGNED', 'INSPECTION_REQUIRED', 'INSPECTION_FAILED', 'READY_TO_START', 'IN_PROGRESS', 'CUSTOMER_PICKED_UP', 'CUSTOMER_DROPPED_OFF', 'WAITING_FOR_CUSTOMER', 'RETURN_JOURNEY', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TripEventType" AS ENUM ('CREATED', 'EDITED', 'RESCHEDULED', 'ASSIGNED', 'UNASSIGNED', 'STATUS_CHANGED', 'INSPECTION_APPROVED', 'REINSPECTION_REQUESTED');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('TRIP_ASSIGNED', 'TRIP_UNASSIGNED', 'TRIP_UPDATED', 'TRIP_CANCELLED', 'TRIP_READY', 'TRIP_REINSPECTION', 'INSPECTION_FAILED', 'VEHICLE_ISSUE', 'TRIP_STARTED', 'TRIP_COMPLETED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ActivityAction" ADD VALUE 'VEHICLE_ISSUE_REPORTED';
ALTER TYPE "ActivityAction" ADD VALUE 'VEHICLE_ISSUE_RESOLVED';
ALTER TYPE "ActivityAction" ADD VALUE 'DRIVER_LEAVE_ADDED';
ALTER TYPE "ActivityAction" ADD VALUE 'DRIVER_LEAVE_REMOVED';
ALTER TYPE "ActivityAction" ADD VALUE 'TRIP_CREATED';
ALTER TYPE "ActivityAction" ADD VALUE 'TRIP_EDITED';
ALTER TYPE "ActivityAction" ADD VALUE 'TRIP_ASSIGNED';
ALTER TYPE "ActivityAction" ADD VALUE 'TRIP_UNASSIGNED';
ALTER TYPE "ActivityAction" ADD VALUE 'TRIP_INSPECTION_FAILED';
ALTER TYPE "ActivityAction" ADD VALUE 'TRIP_INSPECTION_REVIEWED';
ALTER TYPE "ActivityAction" ADD VALUE 'TRIP_STARTED';
ALTER TYPE "ActivityAction" ADD VALUE 'TRIP_COMPLETED';
ALTER TYPE "ActivityAction" ADD VALUE 'TRIP_CANCELLED';

-- AlterTable
ALTER TABLE "inspections" ADD COLUMN     "suitable" BOOLEAN,
ADD COLUMN     "tripId" UUID;

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "pushToken" TEXT;

-- AlterTable
ALTER TABLE "vehicles" ADD COLUMN     "color" TEXT,
ADD COLUMN     "seats" INTEGER,
ADD COLUMN     "vin" TEXT;

-- CreateTable
CREATE TABLE "vehicle_issues" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "vehicleId" UUID NOT NULL,
    "inspectionId" UUID,
    "checkpoint" TEXT,
    "description" TEXT NOT NULL,
    "reportedById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ,
    "resolvedById" UUID,
    "resolution" TEXT,

    CONSTRAINT "vehicle_issues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "driver_leaves" (
    "id" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "startsAt" TIMESTAMPTZ NOT NULL,
    "endsAt" TIMESTAMPTZ NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "driver_leaves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trips" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "pickupAddress" TEXT NOT NULL,
    "dropoffAddress" TEXT NOT NULL,
    "pickupAt" TIMESTAMPTZ NOT NULL,
    "endsAt" TIMESTAMPTZ NOT NULL,
    "timeZone" TEXT NOT NULL,
    "waitForCustomer" BOOLEAN NOT NULL DEFAULT false,
    "waitMinutes" INTEGER,
    "appointment" TEXT,
    "returnAddress" TEXT,
    "instructions" TEXT,
    "status" "TripStatus" NOT NULL DEFAULT 'PENDING',
    "driverId" UUID,
    "vehicleId" UUID,
    "startedAt" TIMESTAMPTZ,
    "completedAt" TIMESTAMPTZ,
    "cancelledAt" TIMESTAMPTZ,
    "cancelReason" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "trips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trip_assignments" (
    "id" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "vehicleId" UUID NOT NULL,
    "startedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMPTZ,

    CONSTRAINT "trip_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trip_events" (
    "id" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "type" "TripEventType" NOT NULL,
    "status" "TripStatus" NOT NULL,
    "detail" TEXT,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trip_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" "NotificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "tripId" UUID,
    "vehicleId" UUID,
    "readAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "vehicle_issues_companyId_createdAt_idx" ON "vehicle_issues"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "vehicle_issues_vehicleId_createdAt_idx" ON "vehicle_issues"("vehicleId", "createdAt");

-- CreateIndex
CREATE INDEX "driver_leaves_driverId_endsAt_idx" ON "driver_leaves"("driverId", "endsAt");

-- CreateIndex
CREATE INDEX "trips_companyId_status_pickupAt_idx" ON "trips"("companyId", "status", "pickupAt");

-- CreateIndex
CREATE INDEX "trips_driverId_pickupAt_idx" ON "trips"("driverId", "pickupAt");

-- CreateIndex
CREATE INDEX "trips_vehicleId_pickupAt_idx" ON "trips"("vehicleId", "pickupAt");

-- CreateIndex
CREATE UNIQUE INDEX "trips_companyId_number_key" ON "trips"("companyId", "number");

-- CreateIndex
CREATE INDEX "trip_assignments_tripId_idx" ON "trip_assignments"("tripId");

-- CreateIndex
CREATE INDEX "trip_assignments_driverId_idx" ON "trip_assignments"("driverId");

-- CreateIndex
CREATE INDEX "trip_assignments_vehicleId_idx" ON "trip_assignments"("vehicleId");

-- CreateIndex
CREATE INDEX "trip_events_tripId_createdAt_idx" ON "trip_events"("tripId", "createdAt");

-- CreateIndex
CREATE INDEX "notifications_userId_createdAt_idx" ON "notifications"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "inspections_vehicleId_createdAt_idx" ON "inspections"("vehicleId", "createdAt");

-- CreateIndex
CREATE INDEX "inspections_tripId_idx" ON "inspections"("tripId");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_pushToken_key" ON "sessions"("pushToken");

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "trips"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_issues" ADD CONSTRAINT "vehicle_issues_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_issues" ADD CONSTRAINT "vehicle_issues_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_issues" ADD CONSTRAINT "vehicle_issues_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "inspections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_issues" ADD CONSTRAINT "vehicle_issues_reportedById_fkey" FOREIGN KEY ("reportedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_issues" ADD CONSTRAINT "vehicle_issues_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "driver_leaves" ADD CONSTRAINT "driver_leaves_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_assignments" ADD CONSTRAINT "trip_assignments_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_assignments" ADD CONSTRAINT "trip_assignments_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_assignments" ADD CONSTRAINT "trip_assignments_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_events" ADD CONSTRAINT "trip_events_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_events" ADD CONSTRAINT "trip_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Not expressible in the Prisma schema:

-- A trip has both a driver and a vehicle, or neither. It needs them from ASSIGNED on.
ALTER TABLE "trips" ADD CONSTRAINT "trips_driver_and_vehicle_check" CHECK (
    ("driverId" IS NULL) = ("vehicleId" IS NULL)
    AND ("driverId" IS NOT NULL OR "status" IN ('PENDING', 'CANCELLED'))
);
ALTER TABLE "trips" ADD CONSTRAINT "trips_period_check" CHECK ("endsAt" > "pickupAt");
ALTER TABLE "driver_leaves" ADD CONSTRAINT "driver_leaves_period_check" CHECK ("endsAt" > "startsAt");

-- A driver and a vehicle are on one trip at a time.
CREATE UNIQUE INDEX "trips_one_underway_per_driver_key" ON "trips" ("driverId") WHERE "status" IN ('IN_PROGRESS', 'CUSTOMER_PICKED_UP', 'CUSTOMER_DROPPED_OFF', 'WAITING_FOR_CUSTOMER', 'RETURN_JOURNEY');
CREATE UNIQUE INDEX "trips_one_underway_per_vehicle_key" ON "trips" ("vehicleId") WHERE "status" IN ('IN_PROGRESS', 'CUSTOMER_PICKED_UP', 'CUSTOMER_DROPPED_OFF', 'WAITING_FOR_CUSTOMER', 'RETURN_JOURNEY');

-- A trip has one current assignment.
CREATE UNIQUE INDEX "trip_assignments_one_current_key" ON "trip_assignments" ("tripId") WHERE "endedAt" IS NULL;

-- Damage that is already known isn't added again until it is resolved.
CREATE UNIQUE INDEX "vehicle_issues_one_open_key" ON "vehicle_issues" ("vehicleId", "checkpoint") WHERE "resolvedAt" IS NULL AND "checkpoint" IS NOT NULL;
