-- CreateEnum
CREATE TYPE "processing_run_status" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "processing_trigger_type" AS ENUM ('INITIAL_UPLOAD', 'RETRY', 'REPROCESS_ALL', 'REPROCESS_NOTES');

-- CreateEnum
CREATE TYPE "outbox_event_status" AS ENUM ('PENDING', 'PUBLISHED', 'FAILED');

-- CreateTable
CREATE TABLE "processing_runs" (
    "id" UUID NOT NULL,
    "lecture_id" UUID NOT NULL,
    "trigger_type" "processing_trigger_type" NOT NULL DEFAULT 'INITIAL_UPLOAD',
    "status" "processing_run_status" NOT NULL DEFAULT 'QUEUED',
    "current_stage" "lecture_processing_status" NOT NULL DEFAULT 'QUEUED',
    "progress_percent" SMALLINT,
    "stage_message" TEXT,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "worker_id" TEXT,
    "lease_expires_at" TIMESTAMPTZ(6),
    "started_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),
    "error_code" TEXT,
    "safe_error_message" TEXT,
    "provider_snapshot" JSONB NOT NULL DEFAULT '{}',
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "processing_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL,
    "event_type" TEXT NOT NULL,
    "aggregate_type" TEXT NOT NULL,
    "aggregate_id" UUID NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "outbox_event_status" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_at" TIMESTAMPTZ(6),
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "processing_runs_lecture_id_created_at_idx" ON "processing_runs"("lecture_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "processing_runs_status_updated_at_idx" ON "processing_runs"("status", "updated_at");

-- CreateIndex
CREATE INDEX "outbox_events_status_next_attempt_at_idx" ON "outbox_events"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "outbox_events_aggregate_id_idx" ON "outbox_events"("aggregate_id");

-- CreateIndex
CREATE INDEX "lectures_processing_status_updated_at_idx" ON "lectures"("processing_status", "updated_at");

-- AddForeignKey
ALTER TABLE "processing_runs" ADD CONSTRAINT "processing_runs_lecture_id_fkey" FOREIGN KEY ("lecture_id") REFERENCES "lectures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "processing_runs" ADD CONSTRAINT "processing_runs_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Enforce valid progress bounds and at most one active run per lecture
ALTER TABLE "processing_runs"
  ADD CONSTRAINT "processing_runs_progress_percent_check"
  CHECK ("progress_percent" IS NULL OR ("progress_percent" >= 0 AND "progress_percent" <= 100));

CREATE UNIQUE INDEX "processing_runs_one_active_per_lecture_idx"
  ON "processing_runs"("lecture_id")
  WHERE "status" IN ('QUEUED', 'RUNNING');
