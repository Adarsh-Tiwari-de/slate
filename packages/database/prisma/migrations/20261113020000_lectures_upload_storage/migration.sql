-- CreateEnum
CREATE TYPE "lecture_processing_status" AS ENUM ('UPLOADED', 'QUEUED', 'PREPROCESSING', 'TRANSCRIBING', 'DIARIZING', 'GENERATING_NOTES', 'REVIEW_REQUIRED', 'FAILED', 'CANCELLED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "lecture_publication_status" AS ENUM ('DRAFT', 'UNPUBLISHED', 'PUBLISHED', 'TRASHED');

-- CreateEnum
CREATE TYPE "audio_language_hint" AS ENUM ('AUTO', 'EN', 'HI', 'HINGLISH');

-- CreateEnum
CREATE TYPE "lecture_asset_kind" AS ENUM ('ORIGINAL_AUDIO', 'PREPROCESSED_WAV', 'EXPORT_PDF', 'EXPORT_DOCX', 'EXPORT_TXT');

-- CreateEnum
CREATE TYPE "upload_session_status" AS ENUM ('PENDING', 'UPLOADED', 'COMPLETED', 'EXPIRED', 'CANCELLED');

-- CreateTable
CREATE TABLE "lectures" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "language_hint" "audio_language_hint" NOT NULL DEFAULT 'AUTO',
    "lecture_date" DATE,
    "course_id" UUID NOT NULL,
    "semester_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "owner_teacher_id" UUID NOT NULL,
    "processing_status" "lecture_processing_status" NOT NULL DEFAULT 'UPLOADED',
    "publication_status" "lecture_publication_status" NOT NULL DEFAULT 'DRAFT',
    "pre_trash_publication_status" "lecture_publication_status",
    "deleted_at" TIMESTAMPTZ(6),
    "deleted_by_id" UUID,
    "purge_after" TIMESTAMPTZ(6),
    "duration_ms" INTEGER,
    "active_transcript_version_id" UUID,
    "active_notes_version_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "lectures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lecture_assets" (
    "id" UUID NOT NULL,
    "lecture_id" UUID NOT NULL,
    "kind" "lecture_asset_kind" NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "original_filename" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "duration_ms" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lecture_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "upload_sessions" (
    "id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "semester_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "language_hint" "audio_language_hint" NOT NULL DEFAULT 'AUTO',
    "lecture_date" DATE,
    "declared_filename" TEXT NOT NULL,
    "declared_mime_type" TEXT NOT NULL,
    "declared_size_bytes" INTEGER NOT NULL,
    "storage_key" TEXT NOT NULL,
    "uploaded_size_bytes" INTEGER,
    "uploaded_sha256" TEXT,
    "status" "upload_session_status" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "lecture_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "upload_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lectures_subject_id_publication_status_deleted_at_idx" ON "lectures"("subject_id", "publication_status", "deleted_at");

-- CreateIndex
CREATE INDEX "lectures_owner_teacher_id_deleted_at_idx" ON "lectures"("owner_teacher_id", "deleted_at");

-- CreateIndex
CREATE INDEX "lectures_semester_id_publication_status_deleted_at_idx" ON "lectures"("semester_id", "publication_status", "deleted_at");

-- CreateIndex
CREATE INDEX "lectures_publication_status_purge_after_idx" ON "lectures"("publication_status", "purge_after");

-- CreateIndex
CREATE UNIQUE INDEX "lecture_assets_storage_key_key" ON "lecture_assets"("storage_key");

-- CreateIndex
CREATE INDEX "lecture_assets_lecture_id_kind_idx" ON "lecture_assets"("lecture_id", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "upload_sessions_storage_key_key" ON "upload_sessions"("storage_key");

-- CreateIndex
CREATE INDEX "upload_sessions_teacher_id_status_idx" ON "upload_sessions"("teacher_id", "status");

-- CreateIndex
CREATE INDEX "upload_sessions_expires_at_idx" ON "upload_sessions"("expires_at");

-- AddForeignKey
ALTER TABLE "lectures" ADD CONSTRAINT "lectures_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lectures" ADD CONSTRAINT "lectures_semester_id_fkey" FOREIGN KEY ("semester_id") REFERENCES "semesters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lectures" ADD CONSTRAINT "lectures_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lectures" ADD CONSTRAINT "lectures_owner_teacher_id_fkey" FOREIGN KEY ("owner_teacher_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lectures" ADD CONSTRAINT "lectures_deleted_by_id_fkey" FOREIGN KEY ("deleted_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lecture_assets" ADD CONSTRAINT "lecture_assets_lecture_id_fkey" FOREIGN KEY ("lecture_id") REFERENCES "lectures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "upload_sessions" ADD CONSTRAINT "upload_sessions_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "upload_sessions" ADD CONSTRAINT "upload_sessions_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "upload_sessions" ADD CONSTRAINT "upload_sessions_lecture_id_fkey" FOREIGN KEY ("lecture_id") REFERENCES "lectures"("id") ON DELETE SET NULL ON UPDATE CASCADE;
