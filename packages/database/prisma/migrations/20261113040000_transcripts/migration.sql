-- CreateEnum
CREATE TYPE "transcript_source" AS ENUM ('MACHINE', 'TEACHER_EDIT', 'REPROCESS', 'IMPORT');

-- CreateEnum
CREATE TYPE "transcript_version_status" AS ENUM ('DRAFT', 'CURRENT', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "transcript_language_mode" AS ENUM ('HINDI', 'ENGLISH', 'HINGLISH', 'MIXED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "transcript_speaker_kind" AS ENUM ('TEACHER', 'STUDENT', 'UNKNOWN', 'OTHER');

-- AlterTable
ALTER TABLE "lecture_assets" ADD COLUMN     "channels" INTEGER,
ADD COLUMN     "sample_rate" INTEGER;

-- CreateTable
CREATE TABLE "transcript_versions" (
    "id" UUID NOT NULL,
    "lecture_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "source" "transcript_source" NOT NULL,
    "status" "transcript_version_status" NOT NULL DEFAULT 'DRAFT',
    "language_detected" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "language_mode" "transcript_language_mode" NOT NULL DEFAULT 'UNKNOWN',
    "provider_id" TEXT,
    "model_id" TEXT,
    "provenance_json" JSONB NOT NULL DEFAULT '{}',
    "processing_run_id" UUID,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transcript_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transcript_speakers" (
    "id" UUID NOT NULL,
    "transcript_version_id" UUID NOT NULL,
    "provider_label" TEXT,
    "display_label" TEXT NOT NULL,
    "speaker_kind" "transcript_speaker_kind" NOT NULL DEFAULT 'UNKNOWN',
    "is_primary_teacher" BOOLEAN NOT NULL DEFAULT false,
    "reference_match_method" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transcript_speakers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transcript_segments" (
    "id" UUID NOT NULL,
    "transcript_version_id" UUID NOT NULL,
    "sequence_number" INTEGER NOT NULL,
    "start_ms" INTEGER NOT NULL,
    "end_ms" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "language_code" TEXT,
    "speaker_id" UUID,
    "confidence" DOUBLE PRECISION,
    "is_edited" BOOLEAN NOT NULL DEFAULT false,
    "overlap_group" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "transcript_segments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "transcript_versions_lecture_id_version_number_idx" ON "transcript_versions"("lecture_id", "version_number" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "transcript_versions_lecture_id_version_number_key" ON "transcript_versions"("lecture_id", "version_number");

-- CreateIndex
CREATE INDEX "transcript_speakers_transcript_version_id_idx" ON "transcript_speakers"("transcript_version_id");

-- CreateIndex
CREATE INDEX "transcript_segments_transcript_version_id_start_ms_idx" ON "transcript_segments"("transcript_version_id", "start_ms");

-- CreateIndex
CREATE UNIQUE INDEX "transcript_segments_transcript_version_id_sequence_number_key" ON "transcript_segments"("transcript_version_id", "sequence_number");

-- AddForeignKey
ALTER TABLE "transcript_versions" ADD CONSTRAINT "transcript_versions_lecture_id_fkey" FOREIGN KEY ("lecture_id") REFERENCES "lectures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transcript_versions" ADD CONSTRAINT "transcript_versions_processing_run_id_fkey" FOREIGN KEY ("processing_run_id") REFERENCES "processing_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transcript_versions" ADD CONSTRAINT "transcript_versions_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transcript_speakers" ADD CONSTRAINT "transcript_speakers_transcript_version_id_fkey" FOREIGN KEY ("transcript_version_id") REFERENCES "transcript_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transcript_segments" ADD CONSTRAINT "transcript_segments_transcript_version_id_fkey" FOREIGN KEY ("transcript_version_id") REFERENCES "transcript_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transcript_segments" ADD CONSTRAINT "transcript_segments_speaker_id_fkey" FOREIGN KEY ("speaker_id") REFERENCES "transcript_speakers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Transcript integrity constraints and partial unique indexes
ALTER TABLE "transcript_segments"
  ADD CONSTRAINT "transcript_segments_time_bounds_check"
  CHECK ("start_ms" >= 0 AND "end_ms" >= "start_ms");

CREATE UNIQUE INDEX "transcript_versions_one_current_per_lecture_idx"
  ON "transcript_versions"("lecture_id")
  WHERE "status" = 'CURRENT';

CREATE UNIQUE INDEX "transcript_speakers_version_provider_label_idx"
  ON "transcript_speakers"("transcript_version_id", "provider_label")
  WHERE "provider_label" IS NOT NULL;
