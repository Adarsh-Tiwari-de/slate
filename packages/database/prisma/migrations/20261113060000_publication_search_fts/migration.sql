-- AlterTable
ALTER TABLE "lectures" ADD COLUMN     "published_at" TIMESTAMPTZ(6),
ADD COLUMN     "published_by_id" UUID;

-- AddForeignKey
ALTER TABLE "lectures" ADD CONSTRAINT "lectures_published_by_id_fkey" FOREIGN KEY ("published_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Full-text search GIN indexes ('simple' preserves Hindi/Devanagari, Hinglish, and English tokens)
CREATE INDEX "lectures_fts_idx" ON "lectures" USING GIN (to_tsvector('simple', coalesce("title", '') || ' ' || coalesce("description", '')));
CREATE INDEX "transcript_segments_fts_idx" ON "transcript_segments" USING GIN (to_tsvector('simple', coalesce("text", '')));
CREATE INDEX "notes_versions_fts_idx" ON "notes_versions" USING GIN (to_tsvector('simple', coalesce("rendered_markdown", '')));

