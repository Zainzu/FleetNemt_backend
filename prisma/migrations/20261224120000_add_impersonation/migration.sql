-- CreateEnum
CREATE TYPE "ImpersonationEndReason" AS ENUM ('EXITED', 'EXPIRED', 'REPLACED', 'LOGIN_ENDED', 'ACCESS_REMOVED', 'COMPANY_BLOCKED');

-- CreateEnum
CREATE TYPE "ImpersonationEventType" AS ENUM ('STARTED', 'START_FAILED', 'REQUEST', 'BLOCKED', 'ENDED');

-- AlterEnum


ALTER TYPE "ActivityAction" ADD VALUE 'SUPPORT_STARTED';
ALTER TYPE "ActivityAction" ADD VALUE 'SUPPORT_ENDED';

-- AlterTable
ALTER TABLE "activity_logs" ADD COLUMN     "impersonationId" UUID;

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "impersonationId" UUID;

-- CreateTable
CREATE TABLE "impersonation_sessions" (
    "id" UUID NOT NULL,
    "superAdminId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "targetRole" "UserRole" NOT NULL DEFAULT 'COMPANY_ADMIN',
    "reason" TEXT NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "startedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "endedAt" TIMESTAMPTZ,
    "endReason" "ImpersonationEndReason",

    CONSTRAINT "impersonation_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "impersonation_events" (
    "id" UUID NOT NULL,
    "type" "ImpersonationEventType" NOT NULL,
    "impersonationId" UUID,
    "actorId" UUID,
    "companyId" UUID,
    "method" TEXT,
    "path" TEXT,
    "detail" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "impersonation_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "impersonation_sessions_startedAt_idx" ON "impersonation_sessions"("startedAt");

-- CreateIndex
CREATE INDEX "impersonation_events_impersonationId_createdAt_idx" ON "impersonation_events"("impersonationId", "createdAt");

-- CreateIndex
CREATE INDEX "impersonation_events_type_createdAt_idx" ON "impersonation_events"("type", "createdAt");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_impersonationId_fkey" FOREIGN KEY ("impersonationId") REFERENCES "impersonation_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_impersonationId_fkey" FOREIGN KEY ("impersonationId") REFERENCES "impersonation_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impersonation_sessions" ADD CONSTRAINT "impersonation_sessions_superAdminId_fkey" FOREIGN KEY ("superAdminId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impersonation_sessions" ADD CONSTRAINT "impersonation_sessions_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impersonation_sessions" ADD CONSTRAINT "impersonation_sessions_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impersonation_events" ADD CONSTRAINT "impersonation_events_impersonationId_fkey" FOREIGN KEY ("impersonationId") REFERENCES "impersonation_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impersonation_events" ADD CONSTRAINT "impersonation_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Not expressible in the Prisma schema:

-- One open impersonation per super admin.
CREATE UNIQUE INDEX "impersonation_sessions_one_open_key" ON "impersonation_sessions" ("superAdminId") WHERE "endedAt" IS NULL;

ALTER TABLE "impersonation_sessions"
    ADD CONSTRAINT "impersonation_sessions_role_check" CHECK ("targetRole" = 'COMPANY_ADMIN'),
    ADD CONSTRAINT "impersonation_sessions_times_check" CHECK ("expiresAt" > "startedAt"),
    ADD CONSTRAINT "impersonation_sessions_end_check" CHECK (("endedAt" IS NULL) = ("endReason" IS NULL));

-- The audit log can't be changed, not even by the app itself.
CREATE FUNCTION "refuse_audit_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% on % is not allowed: it is an audit log', TG_OP, TG_TABLE_NAME;
END $$;

CREATE TRIGGER "impersonation_events_append_only" BEFORE UPDATE OR DELETE ON "impersonation_events"
    FOR EACH ROW EXECUTE FUNCTION "refuse_audit_change"();
CREATE TRIGGER "impersonation_events_no_truncate" BEFORE TRUNCATE ON "impersonation_events"
    FOR EACH STATEMENT EXECUTE FUNCTION "refuse_audit_change"();
CREATE TRIGGER "impersonation_sessions_no_delete" BEFORE DELETE ON "impersonation_sessions"
    FOR EACH ROW EXECUTE FUNCTION "refuse_audit_change"();
CREATE TRIGGER "impersonation_sessions_no_truncate" BEFORE TRUNCATE ON "impersonation_sessions"
    FOR EACH STATEMENT EXECUTE FUNCTION "refuse_audit_change"();

-- The only change to an impersonation is ending it, once: never its company, person or expiry.
CREATE FUNCTION "only_end_impersonation"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD."endedAt" IS NOT NULL OR NEW."endedAt" IS NULL
        OR to_jsonb(NEW) - 'endedAt' - 'endReason' <> to_jsonb(OLD) - 'endedAt' - 'endReason' THEN
        RAISE EXCEPTION 'An impersonation can only be ended, once';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER "impersonation_sessions_only_end" BEFORE UPDATE ON "impersonation_sessions"
    FOR EACH ROW EXECUTE FUNCTION "only_end_impersonation"();
