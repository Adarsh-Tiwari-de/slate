import os
from doc_helpers import (
    add_chapter_heading,
    add_sec_heading,
    add_para,
    add_bullet,
    add_figure,
    add_styled_table,
)

DIAG_DIR = os.path.join(os.path.dirname(__file__), "diagrams")


def build_chapter3(doc):
    add_chapter_heading(doc, "CHAPTER 3: SYSTEM DESIGN AND METHODOLOGY", page_break=True)

    # 3.1
    add_sec_heading(doc, "3.1 Software Development Life Cycle (Agile Milestone Methodology)", level=2)
    add_para(
        doc,
        "Slate was engineered using an iterative Agile Software Development Life Cycle (SDLC) organized into eleven incremental, vertically verifiable milestones (Milestones 0 through 10). Rather than deferring integration and testing until the end of the semester, each milestone delivered a complete, end-to-end slice—spanning database migrations, domain policies, REST API routes, background worker logic, React UI components, and automated integration tests.",
    )
    add_para(
        doc,
        "Milestone 0 established the TypeScript monorepo, formatting, linting, and PostgreSQL/Valkey health checks. Milestones 1 and 2 delivered authentication, Argon2id/CSRF security, and the six-level academic hierarchy. Milestones 3 through 5 implemented audio-only upload validation, the transactional outbox/BullMQ worker pipeline, and pluggable STT/diarization adapters. Milestones 6 through 8 added versioned transcript editing, schema-validated LLM notes generation, explicit teacher publication, PostgreSQL full-text search, and multi-format exports. Finally, Milestones 9 and 10 completed revocable share links, the 30-day Recycle Bin retention purge, administrative provider configuration, rate limiting, and the full Playwright E2E acceptance suite.",
    )

    # 3.2
    add_sec_heading(doc, "3.2 Layered 4-Tier System Architecture", level=2)
    add_para(
        doc,
        "Slate follows a clean layered architecture in which four cooperative tiers isolate browser presentation, synchronous HTTP/RBAC enforcement, asynchronous AI computation, and durable persistence. Separating long-running speech recognition and language model inference into isolated worker processes ensures that web requests remain fast and non-blocking even when multiple teachers upload hour-long lectures concurrently.",
    )
    add_figure(
        doc,
        os.path.join(DIAG_DIR, "fig_3_1_architecture.png"),
        "Figure 3.1: SLATE Layered 4-Tier System Architecture",
        width_inches=6.3,
    )
    add_bullet(doc, "1. Client Presentation Layer (@slate/web): ", "A React 19, TypeScript, and Tailwind CSS Single-Page Application (SPA) providing dedicated workspaces for Administrators, Teachers, Students, and unauthenticated public share visitors (/shared/:token).")
    add_bullet(doc, "2. Backend Application & API Layer (@slate/api): ", "A Node.js 24 LTS and Express REST API enforcing HttpOnly cookie sessions, CSRF protection, Helmet security headers, rate limiting, centralized RBAC policies (@slate/domain), HTTP 206 audio range streaming, and Server-Sent Events (SSE) for real-time job progress.")
    add_bullet(doc, "3. Asynchronous Queue & AI Processing Layer (@slate/worker & @slate/providers): ", "A Valkey/Redis + BullMQ job queue backed by a PostgreSQL transactional outbox reconciler. Workers execute FFmpeg audio normalization, chunked STT, speaker diarization, and schema-validated LLM structured notes generation.")
    add_bullet(doc, "4. Persistence & Protected Storage Layer (@slate/database & @slate/storage): ", "PostgreSQL 18 accessed via Prisma 7 ORM stores all relational entities, versioned transcripts/notes, GIN full-text search indexes, and audit logs, while private local disk storage holds content-addressed audio assets.")

    # 3.3
    add_sec_heading(doc, "3.3 Six-Level Institutional Hierarchy", level=2)
    add_para(
        doc,
        "Unlike generic meeting transcription tools, Slate models the formal organizational structure of an academic institution. Content is scoped across six hierarchical levels: Institute -> Department -> Course -> Semester -> Subject -> Lecture. While Institute and Department define the deployment and administrative governance boundary, Course, Semester, Subject, and Lecture are represented as first-class relational tables in PostgreSQL.",
    )
    add_figure(
        doc,
        os.path.join(DIAG_DIR, "fig_3_2_hierarchy.png"),
        "Figure 3.2: Six-Level Institutional Hierarchy and Scoping Model",
        width_inches=6.3,
    )
    add_para(
        doc,
        "Access to lectures is governed by two explicit mapping tables: TeacherAssignment (binding a TEACHER user to an assigned Subject) and StudentEnrollment (binding a STUDENT user to a Semester and optional Subject with an ACTIVE, DROPPED, or COMPLETED status). This guarantees that teachers only upload and curate lectures for subjects they teach, and students only access published material for subjects in which they are actively enrolled.",
    )

    # 3.4
    add_sec_heading(doc, "3.4 Role-Based Access Control (RBAC) Matrix", level=2)
    add_para(
        doc,
        "All authorization decisions are centralized in packages/domain/src/policies.ts [14]. Before any role check succeeds, isActorOperational() verifies that the user’s status is not DISABLED and that mustChangePassword is false (forcing newly invited users to rotate their temporary password on first sign-in). Table 3.1 summarizes the verified permission matrix across all system capabilities.",
    )
    add_styled_table(
        doc,
        ["System Capability / Action", "ADMIN", "TEACHER (Assigned)", "STUDENT (Enrolled)", "Public (/shared/:token)"],
        [
            ["User Provisioning & Password Reset", "Allowed", "Denied", "Denied", "Denied"],
            ["Course, Semester, Subject & Enrollment CRUD", "Allowed", "Denied", "Denied", "Denied"],
            ["AI Provider Registry & Connectivity Test", "Allowed", "Denied", "Denied", "Denied"],
            ["System Health, Job Retries & Audit Logs", "Allowed", "Denied", "Denied", "Denied"],
            ["Upload Audio-Only Lecture Recording", "Allowed (Support)", "Allowed (Assigned Subject)", "Denied", "Denied"],
            ["View Draft / Review-Required Lectures", "Allowed", "Allowed (Owner/Assigned)", "Denied (403/404)", "Denied"],
            ["Edit Transcript & Notes Versions", "Allowed", "Allowed (Owner/Assigned)", "Denied", "Denied"],
            ["Publish / Unpublish Lecture", "Allowed", "Allowed (when Ready)", "Denied", "Denied"],
            ["View Published Lectures & Search FTS", "Allowed", "Allowed (Scoped)", "Allowed (ACTIVE Enroll)", "Allowed (Valid Token)"],
            ["Export TXT / Markdown / DOCX / PDF", "Allowed", "Allowed", "Allowed (Published)", "Allowed (Notes/Transcript)"],
            ["Create / Revoke Public Share Links", "Allowed", "Allowed (Owner/Assigned)", "Denied", "Denied"],
            ["Soft-Delete & Restore (Recycle Bin)", "Allowed", "Allowed (Owner/Admin)", "Denied", "Denied"],
            ["Permanent Purge (or 30-Day Auto-Purge)", "Allowed", "Denied (Admin/Worker)", "Denied", "Denied"],
        ],
        col_widths=[2.1, 0.95, 1.25, 1.1, 0.9],
        caption="Table 3.1: Centralized Role-Based Access Control (RBAC) Permission Matrix",
        font_size=8.5,
    )

    # 3.5
    add_sec_heading(doc, "3.5 Database Design: ER Diagram and Prisma Data Dictionary", level=2)
    add_para(
        doc,
        "Slate’s relational schema is defined in packages/database/prisma/schema.prisma and comprises 20 models and 16 PostgreSQL enums, managed through 9 sequential SQL migrations (20261113000000_init through 20261113080000_providers_notifications). Figure 3.3 illustrates the Entity-Relationship (ER) diagram across all 20 models.",
    )
    add_figure(
        doc,
        os.path.join(DIAG_DIR, "fig_3_3_er_diagram.png"),
        "Figure 3.3: SLATE Entity-Relationship (ER) Diagram (20 Prisma Models)",
        width_inches=6.3,
    )

    add_para(
        doc,
        "Tables 3.2 through 3.15 provide the complete model-by-model data dictionary derived directly from schema.prisma, detailing primary keys, foreign keys, data types, constraints, and relationships.",
    )

    # Group models cleanly into comprehensive data dictionary tables
    add_styled_table(
        doc,
        ["Field Name", "Type / DB Type", "Constraints & Purpose"],
        [
            ["id", "String (UUID)", "@id @default(uuid()) — Primary key"],
            ["email", "String", "@unique — Institutional login email"],
            ["displayName", "String", "Mapped to display_name"],
            ["passwordHash", "String", "Argon2id hash (password_hash)"],
            ["role", "UserRole (Enum)", "ADMIN | TEACHER | STUDENT"],
            ["status", "UserStatus (Enum)", "ACTIVE | INVITED | DISABLED (default ACTIVE)"],
            ["mustChangePassword", "Boolean", "Default true; gates operational access"],
            ["lastLoginAt / passwordChangedAt", "DateTime? (Timestamptz)", "Security lifecycle timestamps"],
            ["createdAt / updatedAt", "DateTime (Timestamptz)", "Record audit timestamps"],
        ],
        col_widths=[1.8, 1.6, 2.9],
        caption="Table 3.2: Data Dictionary — User Model (users)",
        font_size=8.5,
    )

    add_styled_table(
        doc,
        ["Model (Table)", "Key Fields & Types", "Constraints, Indexes & Relations"],
        [
            [
                "Session (sessions)",
                "id (UUID PK), tokenHash (String UQ), csrfTokenHash (String), userId (UUID FK), expiresAt, idleExpiresAt, lastActivityAt, revokedAt?, ipAddress (Inet?), userAgent?",
                "Belongs to User (onDelete: Cascade). Indexes on [userId, revokedAt] and [expiresAt].",
            ],
            [
                "AuditEvent (audit_events)",
                "id (UUID PK), actorUserId (UUID? FK), action (String), resourceType (String), resourceId (UUID?), occurredAt, requestId?, ipAddress?, metadata (JsonB)",
                "Append-only log; actorUser SetNull on delete. Indexes on [occurredAt DESC] and [resourceType, resourceId, occurredAt DESC].",
            ],
            [
                "Notification (notifications)",
                "id (UUID PK), userId (UUID FK), type (String), title (String), body (String), resourceType?, resourceId?, readAt?, createdAt",
                "Belongs to User (Cascade). Index on [userId, readAt, createdAt DESC].",
            ],
        ],
        col_widths=[1.4, 2.5, 2.4],
        caption="Table 3.3: Data Dictionary — Session, AuditEvent, and Notification Models",
        font_size=8.5,
    )

    add_styled_table(
        doc,
        ["Model (Table)", "Key Fields & Types", "Constraints, Indexes & Relations"],
        [
            [
                "Course (courses)",
                "id (UUID PK), code (String UQ), title (String), description (String), isArchived (Boolean), createdAt, updatedAt",
                "1:N with Semester and Lecture.",
            ],
            [
                "Semester (semesters)",
                "id (UUID PK), courseId (UUID FK), code (String), name (String), startsAt?, endsAt?, isActive (Boolean)",
                "Unique [courseId, code]; Restrict on Course delete. 1:N with Subject, StudentEnrollment, Lecture.",
            ],
            [
                "Subject (subjects)",
                "id (UUID PK), semesterId (UUID FK), code (String), title (String), description (String), isArchived (Boolean)",
                "Unique [semesterId, code]; Restrict on Semester delete. 1:N with TeacherAssignment, StudentEnrollment, Lecture, UploadSession.",
            ],
            [
                "TeacherAssignment (teacher_assignments)",
                "id (UUID PK), teacherId (UUID FK), subjectId (UUID FK), assignedById (UUID? FK), createdAt",
                "Unique [teacherId, subjectId]; Cascade on User/Subject delete.",
            ],
            [
                "StudentEnrollment (student_enrollments)",
                "id (UUID PK), studentId (UUID FK), semesterId (UUID FK), subjectId (UUID? FK), status (EnrollmentStatus), enrolledById?",
                "Status: ACTIVE | DROPPED | COMPLETED. Indexes on [studentId, status], [semesterId, status], [subjectId, status].",
            ],
        ],
        col_widths=[1.5, 2.5, 2.3],
        caption="Table 3.4: Data Dictionary — Academic Hierarchy & Scoping Models",
        font_size=8.5,
    )

    add_styled_table(
        doc,
        ["Field Name", "Type / DB Type", "Constraints & Purpose"],
        [
            ["id", "String (UUID)", "@id @default(uuid())"],
            ["title / description", "String", "Lecture title & optional topic summary"],
            ["languageHint", "AudioLanguageHint", "AUTO | EN | HI | HINGLISH (default AUTO)"],
            ["lectureDate", "DateTime? (Date)", "Optional classroom delivery date"],
            ["courseId / semesterId / subjectId", "String (UUID FK)", "Restrict delete; links to academic hierarchy"],
            ["ownerTeacherId", "String (UUID FK)", "Restrict delete; owning Teacher User"],
            ["processingStatus", "LectureProcessingStatus", "UPLOADED | QUEUED | PREPROCESSING | TRANSCRIBING | DIARIZING | GENERATING_NOTES | REVIEW_REQUIRED | FAILED | CANCELLED | COMPLETED"],
            ["publicationStatus", "LecturePublicationStatus", "DRAFT | UNPUBLISHED | PUBLISHED | TRASHED (default DRAFT)"],
            ["publishedAt / publishedById", "DateTime? / UUID?", "Publication audit metadata"],
            ["preTrashPublicationStatus / deletedAt / deletedById / purgeAfter", "Enum? / DateTime? / UUID?", "30-day Recycle Bin state & retention deadline"],
            ["durationMs", "Int?", "FFprobe-verified audio duration in milliseconds"],
            ["activeTranscriptVersionId / activeNotesVersionId", "String? (UUID)", "Pointers to current teacher-approved versions"],
        ],
        col_widths=[2.0, 1.5, 2.8],
        caption="Table 3.5: Data Dictionary — Lecture Aggregate Model (lectures)",
        font_size=8.5,
    )

    add_styled_table(
        doc,
        ["Model (Table)", "Key Fields & Types", "Constraints, Indexes & Relations"],
        [
            [
                "UploadSession (upload_sessions)",
                "id (UUID PK), teacherId (FK), courseId, semesterId, subjectId (FK), title, declaredFilename, declaredMimeType, declaredSizeBytes, storageKey (UQ), uploadedSizeBytes?, uploadedSha256?, status (UploadSessionStatus), expiresAt, lectureId?",
                "Status: PENDING | UPLOADED | COMPLETED | EXPIRED | CANCELLED. Tracks two-step upload lifecycle.",
            ],
            [
                "LectureAsset (lecture_assets)",
                "id (UUID PK), lectureId (UUID FK), kind (LectureAssetKind), storageKey (String UQ), mimeType, originalFilename, sizeBytes (Int), sha256 (String), durationMs?, sampleRate?, channels?",
                "Kind: ORIGINAL_AUDIO | PREPROCESSED_WAV | EXPORT_PDF | EXPORT_DOCX | EXPORT_TXT. Cascade on Lecture.",
            ],
            [
                "ProcessingRun (processing_runs)",
                "id (UUID PK), lectureId (UUID FK), triggerType (ProcessingTriggerType), status (ProcessingRunStatus), currentStage, progressPercent (SmallInt?), stageMessage?, attemptCount, workerId?, leaseExpiresAt?, errorCode?, safeErrorMessage?, providerSnapshot (Json)",
                "Tracks worker lease, retries, and sanitized error messages. Index on [lectureId, createdAt DESC].",
            ],
            [
                "OutboxEvent (outbox_events)",
                "id (UUID PK), eventType (String), aggregateType (String), aggregateId (UUID), payload (Json), status (OutboxEventStatus), attempts, nextAttemptAt, publishedAt?, lastError?",
                "Transactional outbox ensuring reliable BullMQ enqueue. Index on [status, nextAttemptAt].",
            ],
        ],
        col_widths=[1.4, 2.7, 2.2],
        caption="Table 3.6: Data Dictionary — Upload, Asset, ProcessingRun, and Outbox Models",
        font_size=8.5,
    )

    add_styled_table(
        doc,
        ["Model (Table)", "Key Fields & Types", "Constraints, Indexes & Relations"],
        [
            [
                "TranscriptVersion (transcript_versions)",
                "id (UUID PK), lectureId (UUID FK), versionNumber (Int), source (TranscriptSource), status (TranscriptVersionStatus), languageDetected (String[]), languageMode (TranscriptLanguageMode), providerId?, modelId?, provenanceJson (Json), processingRunId?, createdByUserId?",
                "Unique [lectureId, versionNumber]. Source: MACHINE | TEACHER_EDIT | REPROCESS | IMPORT. Status: DRAFT | CURRENT | SUPERSEDED.",
            ],
            [
                "TranscriptSpeaker (transcript_speakers)",
                "id (UUID PK), transcriptVersionId (UUID FK), providerLabel?, displayLabel (String), speakerKind (TEACHER|STUDENT|UNKNOWN|OTHER), isPrimaryTeacher (Boolean), referenceMatchMethod?",
                "Cascade on TranscriptVersion. Supports speaker renaming in UI.",
            ],
            [
                "TranscriptSegment (transcript_segments)",
                "id (UUID PK), transcriptVersionId (UUID FK), sequenceNumber (Int), startMs (Int), endMs (Int), text (String), languageCode?, speakerId?, confidence (Float?), isEdited (Boolean), overlapGroup?",
                "Unique [transcriptVersionId, sequenceNumber]. Index on [transcriptVersionId, startMs].",
            ],
            [
                "NotesVersion (notes_versions)",
                "id (UUID PK), lectureId (UUID FK), transcriptVersionId (UUID FK), versionNumber (Int), source (NotesSource), status (NotesVersionStatus), languageMode, schemaVersion (Int), contentJson (Json), renderedMarkdown (String), providerId?, modelId?",
                "Unique [lectureId, versionNumber]. Stores both structured JSON and rendered Markdown.",
            ],
            [
                "ShareLink (share_links)",
                "id (UUID PK), lectureId (UUID FK), tokenHash (String UQ), tokenPrefix (String), label?, createdByUserId (FK), revokedById?, revokedAt?, expiresAt?, lastAccessedAt?, accessCount (BigInt)",
                "Stores SHA-256 hash of public token (never raw token). Index on [lectureId, revokedAt, createdAt DESC].",
            ],
            [
                "ProviderConfig (provider_configs)",
                "id (UUID PK), providerType (STT|DIARIZATION|LLM|AUDIO_PREPROCESSING), providerId, displayName, isEnabled, isDefault, configurationJson (Json), secretReference?, lastTestedAt?, lastTestStatus?, lastTestMessage?",
                "Unique [providerType, providerId]. Stores env var reference only, never raw API keys.",
            ],
        ],
        col_widths=[1.4, 2.7, 2.2],
        caption="Table 3.7: Data Dictionary — Transcript, Notes, ShareLink, and ProviderConfig Models",
        font_size=8.5,
    )

    # 3.6 DFDs
    add_sec_heading(doc, "3.6 Data Flow Diagrams (DFD Level 0 and Level 1)", level=2)
    add_para(
        doc,
        "Data Flow Diagrams illustrate how data enters, transforms, and persists within Slate. Figure 3.4 presents the Level 0 Context Diagram, showing Slate as a single boundary interacting with four external entities: Administrator, Teacher, Student, and External STT/LLM Providers.",
    )
    add_figure(
        doc,
        os.path.join(DIAG_DIR, "fig_3_4_dfd_level0.png"),
        "Figure 3.4: SLATE Data Flow Diagram — Level 0 (Context Diagram)",
        width_inches=6.3,
    )
    add_para(
        doc,
        "Figure 3.5 decomposes the platform into six Level 1 processes—1.0 Authentication & RBAC, 2.0 Academic Setup, 3.0 Audio Upload & Inspection, 4.0 Asynchronous AI Pipeline, 5.0 Two-Stage Editorial Review, and 6.0 Scoped Student Delivery—interacting with four persistent data stores (D1–D4).",
    )
    add_figure(
        doc,
        os.path.join(DIAG_DIR, "fig_3_5_dfd_level1.png"),
        "Figure 3.5: SLATE Data Flow Diagram — Level 1",
        width_inches=6.3,
    )

    # 3.7 Use Case
    add_sec_heading(doc, "3.7 Use Case Diagram and Actor Responsibilities", level=2)
    add_para(
        doc,
        "Figure 3.6 captures the functional interactions between Slate’s four primary actors (Administrator, Teacher, Student, and Background Worker) and the platform’s core use cases.",
    )
    add_figure(
        doc,
        os.path.join(DIAG_DIR, "fig_3_6_use_case.png"),
        "Figure 3.6: SLATE Use Case Diagram",
        width_inches=6.3,
    )

    # 3.8 Sequence Diagram
    add_sec_heading(doc, "3.8 Sequence Diagram: Asynchronous STT & LLM Pipeline", level=2)
    add_para(
        doc,
        "Figure 3.7 traces the exact temporal sequence of messages when a teacher uploads a lecture audio file through to asynchronous transcription, diarization, structured notes generation, live SSE status updates, and manual publication.",
    )
    add_figure(
        doc,
        os.path.join(DIAG_DIR, "fig_3_7_sequence_pipeline.png"),
        "Figure 3.7: Sequence Diagram for Asynchronous STT & LLM Processing Pipeline",
        width_inches=6.3,
    )

    # 3.9 8-Step Editorial Workflow
    add_sec_heading(doc, "3.9 Eight-Step Teacher-Supervised Editorial Workflow", level=2)
    add_para(
        doc,
        "Consistent with Section 5 of the project synopsis, Slate enforces an eight-step operational workflow with two mandatory teacher editorial gates. Figure 3.8 illustrates this end-to-end progression.",
    )
    add_figure(
        doc,
        os.path.join(DIAG_DIR, "fig_3_8_editorial_workflow.png"),
        "Figure 3.8: Eight-Step Teacher-Supervised Editorial Workflow of Slate",
        width_inches=6.3,
    )
    add_para(
        doc,
        "First, the Administrator configures the academic hierarchy, assigns teachers to subjects, enrolls students, and registers STT/LLM providers. Second, an authorized teacher uploads an audio-only lecture recording under an assigned subject. Third, the server persists the file and queues a background transcription run via the outbox and Valkey/BullMQ. Fourth, the teacher reviews timestamps and speaker labels in the transcript editor and saves a verified version (Gate 1). Fifth, the LLM adapter drafts topic-based structured notes from the verified transcript. Sixth, the teacher edits headings, definitions, explanations, methods, and examples while the lecture remains in DRAFT. Seventh, the teacher manually publishes the approved notes (Gate 2). Eighth, enrolled students search, read, and export published notes while Administrators monitor health, jobs, and audit logs.",
    )

    # 3.10 State Machines & Optimistic Concurrency
    add_sec_heading(doc, "3.10 State Machines and Optimistic Concurrency Control", level=2)
    add_para(
        doc,
        "To guarantee deterministic lifecycle behavior across asynchronous workers and concurrent browser sessions, packages/domain/src/state-machines.ts and schema.prisma define strict enumerations and state transitions. Table 3.8 documents all 16 PostgreSQL enums used across Slate’s data model.",
    )
    add_styled_table(
        doc,
        ["Enum Name", "Allowed Values"],
        [
            ["UserRole", "ADMIN, TEACHER, STUDENT"],
            ["UserStatus", "ACTIVE, INVITED, DISABLED"],
            ["EnrollmentStatus", "ACTIVE, DROPPED, COMPLETED"],
            ["LectureProcessingStatus", "UPLOADED, QUEUED, PREPROCESSING, TRANSCRIBING, DIARIZING, GENERATING_NOTES, REVIEW_REQUIRED, FAILED, CANCELLED, COMPLETED"],
            ["LecturePublicationStatus", "DRAFT, UNPUBLISHED, PUBLISHED, TRASHED"],
            ["AudioLanguageHint", "AUTO, EN, HI, HINGLISH"],
            ["LectureAssetKind", "ORIGINAL_AUDIO, PREPROCESSED_WAV, EXPORT_PDF, EXPORT_DOCX, EXPORT_TXT"],
            ["UploadSessionStatus", "PENDING, UPLOADED, COMPLETED, EXPIRED, CANCELLED"],
            ["ProcessingRunStatus", "QUEUED, RUNNING, SUCCEEDED, FAILED, CANCELLED"],
            ["ProcessingTriggerType", "INITIAL_UPLOAD, RETRY, REPROCESS_ALL, REPROCESS_NOTES"],
            ["OutboxEventStatus", "PENDING, PUBLISHED, FAILED"],
            ["TranscriptSource / NotesSource", "MACHINE, TEACHER_EDIT, REPROCESS, IMPORT"],
            ["TranscriptVersionStatus / NotesVersionStatus", "DRAFT, CURRENT, SUPERSEDED"],
            ["TranscriptLanguageMode", "HINDI, ENGLISH, HINGLISH, MIXED, UNKNOWN"],
            ["TranscriptSpeakerKind", "TEACHER, STUDENT, UNKNOWN, OTHER"],
            ["ProviderType", "STT, DIARIZATION, LLM, AUDIO_PREPROCESSING"],
        ],
        col_widths=[2.3, 4.0],
        caption="Table 3.8: Complete PostgreSQL Enumerations Reference (schema.prisma)",
        font_size=8.5,
    )
    add_para(
        doc,
        "When a teacher saves an edited transcript or notes version, the client transmits the expected baseVersionId (or baseVersionNumber). The persistence layer executes inside a PostgreSQL SERIALIZABLE transaction: if another edit has already promoted a newer CURRENT version, the transaction aborts and the API returns HTTP 409 VERSION_CONFLICT, prompting the user to reload the latest version rather than silently overwriting a colleague’s work.",
    )

    add_styled_table(
        doc,
        ["State Machine", "Valid Transitions & Guard Conditions"],
        [
            [
                "LectureProcessingStatus",
                "UPLOADED -> QUEUED -> PREPROCESSING -> TRANSCRIBING -> DIARIZING -> GENERATING_NOTES -> REVIEW_REQUIRED -> COMPLETED. Any active stage may transition to FAILED (retryable by Admin/IT via POST /admin/jobs/:runId/retry) or CANCELLED.",
            ],
            [
                "LecturePublicationStatus",
                "DRAFT -> PUBLISHED (only when processingStatus is REVIEW_REQUIRED or COMPLETED); PUBLISHED -> UNPUBLISHED (hides from Student Library immediately); DRAFT/UNPUBLISHED/PUBLISHED -> TRASHED (sets preTrashPublicationStatus and purgeAfter = +30 days); TRASHED -> restored to preTrashPublicationStatus.",
            ],
            [
                "UploadSessionStatus",
                "PENDING -> UPLOADED (after PUT /content) -> COMPLETED (after FFprobe audio-only verification & Lecture creation); PENDING -> EXPIRED or CANCELLED.",
            ],
            [
                "ProcessingRunStatus",
                "QUEUED -> RUNNING (worker acquires time-bounded leaseExpiresAt) -> SUCCEEDED | FAILED | CANCELLED. Expired leases are reclaimed safely by OutboxReconciler / worker recovery.",
            ],
        ],
        col_widths=[1.8, 4.5],
        caption="Table 3.9: Domain State Machine Transitions and Guard Conditions",
        font_size=8.8,
    )

    # 3.11 Structured Notes Schema
    add_sec_heading(doc, "3.11 Structured Notes JSON Schema and Repair Pipeline", level=2)
    add_para(
        doc,
        "Rather than storing unstructured free-form LLM text, Slate enforces StructuredNotesContentSchema (defined in @slate/contracts). Every generated or teacher-edited NotesVersion stores both the validated JSON object (contentJson) and a deterministic rendered Markdown representation (renderedMarkdown). The schema comprises: title, overview (concise grounded summary), keyPoints (bulleted takeaways), definitions (term-and-explanation pairs), methods (step-by-step procedures or algorithms), examples (worked classroom illustrations), and qaRecap (questions and answers raised during the lecture). If an LLM provider returns malformed JSON or omits required keys, @slate/providers/src/notes.ts automatically invokes a targeted repair prompt before persisting the draft.",
    )
