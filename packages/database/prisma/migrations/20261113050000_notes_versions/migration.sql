-- CreateEnum
CREATE TYPE "notes_source" AS ENUM ('MACHINE', 'TEACHER_EDIT', 'REPROCESS', 'IMPORT');

-- CreateEnum
CREATE TYPE "notes_version_status" AS ENUM ('DRAFT', 'CURRENT', 'SUPERSEDED');

-- CreateTable
CREATE TABLE "notes_versions" (
    "id" UUID NOT NULL,
    "lecture_id" UUID NOT NULL,
    "transcript_version_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "source" "notes_source" NOT NULL,
    "status" "notes_version_status" NOT NULL DEFAULT 'DRAFT',
    "language_mode" "transcript_language_mode" NOT NULL DEFAULT 'UNKNOWN',
    "schema_version" INTEGER NOT NULL DEFAULT 1,
    "content_json" JSONB NOT NULL,
    "rendered_markdown" TEXT NOT NULL,
    "provider_id" TEXT,
    "model_id" TEXT,
    "processing_run_id" UUID,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notes_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notes_versions_lecture_id_version_number_idx" ON "notes_versions"("lecture_id", "version_number" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "notes_versions_lecture_id_version_number_key" ON "notes_versions"("lecture_id", "version_number");

-- AddForeignKey
ALTER TABLE "notes_versions" ADD CONSTRAINT "notes_versions_lecture_id_fkey" FOREIGN KEY ("lecture_id") REFERENCES "lectures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notes_versions" ADD CONSTRAINT "notes_versions_transcript_version_id_fkey" FOREIGN KEY ("transcript_version_id") REFERENCES "transcript_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notes_versions" ADD CONSTRAINT "notes_versions_processing_run_id_fkey" FOREIGN KEY ("processing_run_id") REFERENCES "processing_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notes_versions" ADD CONSTRAINT "notes_versions_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Enforce at most one CURRENT notes version per lecture
CREATE UNIQUE INDEX "notes_versions_one_current_per_lecture_idx" ON "notes_versions"("lecture_id") WHERE "status" = 'CURRENT';
