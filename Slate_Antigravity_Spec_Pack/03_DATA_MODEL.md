# 03 — Data Model and Database Specification

## 1. Database conventions

- PostgreSQL UUID primary keys.
- `created_at`, `updated_at` timestamps in UTC (`timestamptz`).
- Store lecture date as a date or explicit institution-local date; do not confuse it with upload timestamp.
- Use enums for stable finite state values.
- Use foreign keys and database constraints for integrity.
- Use soft-delete fields only where lifecycle requires them.
- Use immutable revision rows for transcript and notes history.
- Store file metadata and storage keys in PostgreSQL; store file bytes in private storage.
- Prisma schema and all migrations must be committed.

## 2. Core entities

### User
Fields:
- `id UUID PK`
- `email CITEXT UNIQUE NOT NULL` (or normalized lowercase text with unique index)
- `display_name TEXT NOT NULL`
- `password_hash TEXT NOT NULL`
- `role USER_ROLE NOT NULL` (`ADMIN`, `TEACHER`, `STUDENT`)
- `status USER_STATUS NOT NULL` (`ACTIVE`, `INVITED`, `DISABLED`)
- `must_change_password BOOLEAN NOT NULL DEFAULT true` for admin-issued initial/reset credentials
- `last_login_at TIMESTAMPTZ NULL`
- `created_at`, `updated_at`

Do not store plaintext passwords. Admin reset should issue a one-time temporary credential or reset flow and force change on next login.

### Course
- `id UUID PK`
- `code TEXT UNIQUE NOT NULL`
- `name TEXT NOT NULL`
- `description TEXT NULL`
- `is_active BOOLEAN DEFAULT true`
- timestamps

### Semester
- `id UUID PK`
- `course_id UUID FK Course`
- `number SMALLINT NOT NULL`
- `name TEXT NOT NULL` (e.g. Semester 1)
- `is_active BOOLEAN DEFAULT true`
- unique `(course_id, number)`

### Subject
- `id UUID PK`
- `semester_id UUID FK Semester`
- `code TEXT`
- `name TEXT NOT NULL`
- `description TEXT NULL`
- `is_active BOOLEAN DEFAULT true`
- unique `(semester_id, code)` when code is present

### StudentEnrollment
- `id UUID PK`
- `student_id UUID FK User`
- `course_id UUID FK Course`
- `semester_id UUID FK Semester`
- `status ENROLLMENT_STATUS` (`ACTIVE`, `INACTIVE`, `COMPLETED`)
- `starts_at`, `ends_at` nullable
- unique active enrollment policy enforced in service/constraint as appropriate

A student can be enrolled in a course/semester. Do not infer authorization from a display label.

### TeacherAssignment
- `id UUID PK`
- `teacher_id UUID FK User`
- `course_id UUID FK Course`
- `subject_id UUID FK Subject NULL` (null can mean course-level assignment)
- `is_active BOOLEAN DEFAULT true`
- unique logical assignment

### Lecture
- `id UUID PK`
- `title TEXT NOT NULL`
- `description TEXT NULL`
- `subject_id UUID FK Subject NOT NULL`
- `lecture_date DATE NOT NULL`
- `owner_teacher_id UUID FK User NOT NULL`
- `processing_status LECTURE_PROCESSING_STATUS NOT NULL`
- `publication_status LECTURE_PUBLICATION_STATUS NOT NULL`
- `visibility` default institution/enrollment scope
- `deleted_at TIMESTAMPTZ NULL`
- `deleted_by_user_id UUID FK User NULL`
- `purge_after TIMESTAMPTZ NULL`
- `published_at TIMESTAMPTZ NULL`
- `unpublished_at TIMESTAMPTZ NULL`
- `current_transcript_version_id UUID NULL`
- `current_notes_version_id UUID NULL`
- timestamps

Processing status and publication status are separate:
- Processing: `UPLOADED`, `QUEUED`, `PREPROCESSING`, `TRANSCRIBING`, `DIARIZING`, `GENERATING_NOTES`, `REVIEW_REQUIRED`, `FAILED`, `CANCELLED`, `COMPLETED`.
- Publication: `DRAFT`, `UNPUBLISHED`, `PUBLISHED`, `TRASHED`.

Avoid a single enum that mixes job and content lifecycle. If a lecture is trashed, retain the prior publication status in a `pre_trash_publication_status` field or lifecycle event so restore can recover it safely.

### LectureAsset
- `id UUID PK`
- `lecture_id UUID FK Lecture`
- `asset_type` (`ORIGINAL_AUDIO`, `NORMALIZED_AUDIO`, `DENOISED_AUDIO`, `EXPORT`, `OTHER`)
- `storage_key TEXT UNIQUE NOT NULL`
- `original_filename TEXT` (display only; sanitize)
- `mime_type TEXT NOT NULL`
- `byte_size BIGINT NOT NULL`
- `sha256 TEXT NOT NULL`
- `duration_ms BIGINT NULL`
- `sample_rate INTEGER NULL`
- `channels SMALLINT NULL`
- `created_at`
- `deleted_at NULL`

### ProcessingRun
- `id UUID PK`
- `lecture_id UUID FK Lecture`
- `status` (`QUEUED`, `RUNNING`, `SUCCEEDED`, `FAILED`, `CANCELLED`)
- `current_stage TEXT`
- `progress_percent SMALLINT NULL` (0–100 only when measurable)
- `stage_message TEXT NULL` (safe user-facing text)
- `attempt_count INTEGER`
- `started_at`, `finished_at`
- `error_code TEXT NULL`
- `safe_error_message TEXT NULL`
- `provider_snapshot JSONB` (IDs/model names/settings only; never secrets)
- `created_by_user_id UUID FK User`
- timestamps

### TranscriptVersion
- `id UUID PK`
- `lecture_id UUID FK Lecture`
- `version_number INTEGER NOT NULL`
- `source` (`MACHINE`, `TEACHER_EDIT`, `REPROCESS`, `IMPORT`)
- `status` (`DRAFT`, `CURRENT`, `SUPERSEDED`)
- `language_detected TEXT[]`
- `language_mode` (`HINDI`, `ENGLISH`, `HINGLISH`, `MIXED`, `UNKNOWN`)
- `provider_id TEXT NULL`
- `model_id TEXT NULL`
- `processing_run_id UUID FK ProcessingRun NULL`
- `created_by_user_id UUID FK User NULL` (null for worker/system)
- `created_at`
- unique `(lecture_id, version_number)`

### TranscriptSegment
- `id UUID PK`
- `transcript_version_id UUID FK TranscriptVersion`
- `sequence_number INTEGER NOT NULL`
- `start_ms BIGINT NOT NULL`
- `end_ms BIGINT NOT NULL`
- `text TEXT NOT NULL`
- `speaker_id UUID FK TranscriptSpeaker NULL`
- `confidence REAL NULL`
- `is_edited BOOLEAN DEFAULT false`
- `overlap_group TEXT NULL`
- `created_at`, `updated_at`
- unique `(transcript_version_id, sequence_number)`
- check `start_ms >= 0 AND end_ms >= start_ms`

Store timestamps as integer milliseconds to avoid floating-point drift. Preserve overlapping turns when provider output supports them. Do not force all turns into a non-overlapping sequence if doing so would erase meaningful interruptions.

### TranscriptSpeaker
- `id UUID PK`
- `transcript_version_id UUID FK TranscriptVersion`
- `provider_label TEXT NULL` (e.g. SPEAKER_00)
- `display_label TEXT NOT NULL` (e.g. Teacher, Student 1, Speaker 2)
- `speaker_kind` (`TEACHER`, `STUDENT`, `UNKNOWN`, `OTHER`)
- `is_primary_teacher BOOLEAN DEFAULT false`
- `reference_match_method TEXT NULL`
- `created_at`
- unique `(transcript_version_id, provider_label)` where provider_label is non-null

Teacher voice references:
- If voice samples are used to help identify the teacher, store them as private, consented reference audio with strict access controls and a retention/deletion policy.
- Do not implement voice cloning or generation.
- Treat speaker matching as probabilistic; teacher must be able to correct labels.
- This capability is optional until the precise consent and provider design is finalized.

### NotesVersion
- `id UUID PK`
- `lecture_id UUID FK Lecture`
- `transcript_version_id UUID FK TranscriptVersion NOT NULL`
- `version_number INTEGER NOT NULL`
- `source` (`AI_GENERATED`, `TEACHER_EDIT`, `IMPORT`)
- `content_json JSONB NOT NULL`
- `rendered_markdown TEXT NULL`
- `status` (`DRAFT`, `CURRENT`, `SUPERSEDED`)
- `provider_id`, `model_id` nullable
- `created_by_user_id UUID FK User NULL`
- `created_at`
- unique `(lecture_id, version_number)`

Structured notes JSON should be validated against a versioned schema (see AI pipeline doc).

### ShareLink
- `id UUID PK`
- `lecture_id UUID FK Lecture`
- `token_hash TEXT UNIQUE NOT NULL`
- `created_by_user_id UUID FK User`
- `created_at`
- `revoked_at TIMESTAMPTZ NULL`
- `revoked_by_user_id UUID FK User NULL`
- `last_accessed_at TIMESTAMPTZ NULL`
- `access_count BIGINT DEFAULT 0`
- optional `expires_at` only if institution explicitly enables expiry
- `label TEXT NULL`

Never store the raw share token. Return it once at creation.

### AuditEvent
- `id UUID PK`
- `actor_user_id UUID FK User NULL` (null for system job)
- `action TEXT NOT NULL`
- `resource_type TEXT NOT NULL`
- `resource_id UUID NULL`
- `occurred_at TIMESTAMPTZ NOT NULL`
- `request_id TEXT NULL`
- `ip_address INET NULL` (apply institutional privacy policy)
- `user_agent TEXT NULL`
- `metadata JSONB NOT NULL DEFAULT '{}'`
- append-only to application roles; no update/delete from normal application code

Never include passwords, reset tokens, share tokens, session IDs, provider secrets or raw audio in metadata.

### Notification
- `id UUID PK`
- `user_id UUID FK User`
- `type TEXT`
- `title TEXT`
- `body TEXT`
- `resource_type TEXT NULL`
- `resource_id UUID NULL`
- `read_at TIMESTAMPTZ NULL`
- `created_at`

### ProviderConfig
- `id UUID PK`
- `provider_type` (`STT`, `DIARIZATION`, `LLM`, `AUDIO_PREPROCESSING`)
- `provider_id TEXT`
- `display_name TEXT`
- `is_enabled BOOLEAN`
- `is_default BOOLEAN`
- `configuration_json JSONB` — non-secret settings only
- `secret_reference TEXT NULL` — reference to environment/secret manager key, not the secret
- `last_tested_at`, `last_test_status`
- timestamps

## 3. Indexes

At minimum:
- User normalized email unique index.
- `Lecture(subject_id, lecture_date DESC)`.
- `Lecture(owner_teacher_id, created_at DESC)`.
- `Lecture(processing_status, updated_at)`.
- `Lecture(publication_status, published_at DESC)`.
- `Lecture(deleted_at, purge_after)` for recycle-bin and purge jobs.
- `ProcessingRun(lecture_id, created_at DESC)`.
- `TranscriptVersion(lecture_id, version_number DESC)`.
- `TranscriptSegment(transcript_version_id, sequence_number)`.
- Full-text search index for published lecture title/description and transcript content; ensure search query joins are authorization-scoped.
- `ShareLink(token_hash)` unique.
- `AuditEvent(occurred_at DESC)`, `(resource_type, resource_id, occurred_at DESC)`.
- `Notification(user_id, read_at, created_at DESC)`.

Use PostgreSQL full-text search initially. Add trigram indexes for fuzzy title/subject search if needed. Do not expose an unscoped search endpoint.

## 4. Transaction and consistency rules

- Creating a lecture and recording its upload metadata must be transactional.
- Queue enqueue after database commit must be reliable. Prefer transactional outbox: create an outbox event in the same transaction, then a dispatcher enqueues it. A simpler prototype may enqueue after commit with a reconciliation task, but document the failure window.
- Publishing must atomically update publication status, published timestamp, current version references and audit event.
- Editing a transcript creates a new version or a safe immutable snapshot; it must not mutate the machine baseline invisibly.
- Notes must point to the transcript version used for generation.
- Restoring a trashed lecture must re-check owner/role and ensure academic scope still exists.
- Permanent purge must remove storage assets and transcript/notes data according to retention policy, while retaining minimal non-content audit evidence if required by policy.
- If storage deletion fails, record a purge retry; do not falsely mark the asset purged.

## 5. Prisma implementation notes

- Use explicit relation names for multiple User→Lecture roles.
- Use `onDelete: Restrict` or `SetNull` where appropriate; do not blindly cascade academic data.
- Use migrations, not `db push`, for shared/production environments.
- Add check constraints and partial indexes with SQL migrations where Prisma schema cannot express them.
- Use JSONB only for genuinely flexible provider metadata/structured note content; relationally model core authorization and lifecycle.
- Use a versioned Zod schema for `NotesVersion.content_json`.
