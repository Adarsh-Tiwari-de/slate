import os
from doc_helpers import (
    add_chapter_heading,
    add_sec_heading,
    add_para,
    add_bullet,
    add_figure,
    add_styled_table,
)

SHOT_DIR = os.path.join(os.path.dirname(__file__), "..", "report_screenshots")


def build_chapter4(doc):
    add_chapter_heading(doc, "CHAPTER 4: IMPLEMENTATION, RESULTS AND DISCUSSION", page_break=True)

    # 4.1
    add_sec_heading(doc, "4.1 Monorepo Structure and Package Architecture", level=2)
    add_para(
        doc,
        "Slate is organized as a pnpm workspace monorepo (pnpm 10.34.9) comprising three deployable applications and six shared internal packages, all compiled under TypeScript 5.9.3 strict mode. This modular structure enforces clear architectural boundaries between domain rules, database persistence, AI provider adapters, and HTTP/UI delivery.",
    )
    add_styled_table(
        doc,
        ["Workspace Package", "Location", "Core Responsibilities"],
        [
            ["@slate/web", "apps/web", "React 19 + Vite + Tailwind CSS SPA with role-scoped dashboards, Lecture Detail workspace, Transcript/Notes editors, and Student Library."],
            ["@slate/api", "apps/api", "Express REST API, cookie/CSRF auth middleware, FFprobe upload validation, SSE progress streams, exports, and admin routes."],
            ["@slate/worker", "apps/worker", "OutboxReconciler, BullMQ processing worker, FFmpeg/STT/Diarization/LLM pipeline, and 30-day retention purge job."],
            ["@slate/database", "packages/database", "Prisma 7 schema (20 models), 9 SQL migrations, generated typed client, and initial Admin/provider seed script."],
            ["@slate/domain", "packages/domain", "Centralized RBAC policy functions (policies.ts) and lecture/processing state machine transitions."],
            ["@slate/contracts", "packages/contracts", "Shared Zod validation schemas and TypeScript DTOs consumed identically by API, Worker, and Web."],
            ["@slate/providers", "packages/providers", "Pluggable adapter factory for FFmpeg preprocessing, OpenAI Whisper / whisper-cli STT, diarization, and LLM structured notes."],
            ["@slate/storage", "packages/storage", "Private local disk storage adapter with SHA-256 checksums, atomic writes, and safe retention cleanup."],
            ["@slate/config", "packages/config", "Environment variable validation, session/upload/retention defaults, and secret reference resolution."],
        ],
        col_widths=[1.35, 1.45, 3.5],
        caption="Table 4.1: SLATE Monorepo Workspace Packages",
        font_size=8.8,
    )

    # 4.2
    add_sec_heading(doc, "4.2 Module-by-Module Implementation Details", level=2)

    add_sec_heading(doc, "4.2.1 Authentication, Session Security, and CSRF Protection", level=3)
    add_para(
        doc,
        "Authentication is implemented in apps/api/src/routes/auth.ts, apps/api/src/services/auth-service.ts, and apps/api/src/middleware/auth.ts. Passwords are hashed using Argon2id with a 12-character minimum policy. Upon successful login, the server creates a persistent Session row in PostgreSQL storing SHA-256 hashes of both the session token and a per-session CSRF token, and sets an HttpOnly, SameSite cookie. All mutating requests (POST, PUT, PATCH, DELETE) must include a matching X-CSRF-Token header and pass CORS origin verification. Newly created INVITED accounts carry mustChangePassword=true; until rotated via POST /api/v1/auth/change-password, @slate/domain’s isActorOperational() blocks access to all non-auth endpoints.",
    )

    add_sec_heading(doc, "4.2.2 Audio-Only Upload Validation and Private Storage", level=3)
    add_para(
        doc,
        "Lecture ingestion uses a two-step session flow (POST /api/v1/lectures/uploads -> PUT /api/v1/lectures/uploads/:uploadId/content -> POST /api/v1/lectures/uploads/:uploadId/complete). During upload completion, audio-inspection.ts invokes FFprobe 9.0.2 to verify the stream metadata. Any file containing a video stream (e.g., an MP4 video container), exceeding MAX_AUDIO_UPLOAD_BYTES (500 MB), or exceeding MAX_AUDIO_DURATION_SECONDS (7,200 seconds / 2 hours) is rejected immediately. Valid audio files are stored in STORAGE_ROOT via @slate/storage with SHA-256 integrity digests.",
    )

    add_sec_heading(doc, "4.2.3 Transactional Outbox, BullMQ Queue, and Worker Pipeline", level=3)
    add_para(
        doc,
        "When an upload completes, prisma-lectures-store.ts atomically creates the Lecture, LectureAsset, ProcessingRun, and an OutboxEvent inside a single PostgreSQL transaction. The @slate/worker process runs OutboxReconciler to publish pending outbox events into BullMQ (backed by Valkey 9.0.7). The ProcessingWorker acquires a time-bounded lease on the ProcessingRun and executes four sequential stages: (1) FFmpeg audio normalization into 16 kHz mono WAV chunks (600s chunks, 5s overlap); (2) STT transcription via the active STT adapter (OpenAI Whisper, local whisper-cli, or mock); (3) speaker diarization; and (4) LLM structured notes generation. Stage transitions are streamed to the browser via Server-Sent Events (GET /api/v1/lectures/:lectureId/events).",
    )

    add_sec_heading(doc, "4.2.4 Versioned Transcript & Notes Editors with Optimistic Concurrency", level=3)
    add_para(
        doc,
        "Teachers review and refine transcripts in TranscriptWorkspace.tsx and structured notes in NotesWorkspace.tsx. Every save creates an immutable new version (TranscriptVersion or NotesVersion) inside a SERIALIZABLE PostgreSQL transaction. If two tabs or editors attempt to modify the same base version concurrently, the API returns HTTP 409 VERSION_CONFLICT, preventing silent overwrites. Structured notes are validated against StructuredNotesContentSchema (overview, keyPoints, definitions, methods, examples, qaRecap); if an LLM returns malformed JSON, @slate/providers/src/notes.ts executes an automatic repair retry, and teacher-edited notes are protected by an overwrite guard.",
    )

    add_sec_heading(doc, "4.2.5 Scoped Full-Text Search, Multi-Format Exports, Share Links & Recycle Bin", level=3)
    add_para(
        doc,
        "Published lectures are indexed using PostgreSQL Generalized Inverted Indexes (GIN) for full-text search across lecture titles, transcript segments, and notes markdown, strictly scoped to the student’s ACTIVE enrollments. Authorized users can export transcripts and notes via apps/api/src/lib/exports.ts in TXT, Markdown, DOCX, and PDF formats, and stream audio via HTTP 206 byte-range requests. Teachers and Admins can also generate unguessable public share links (/shared/:token, stored as SHA-256 hashes in ShareLink) that can be revoked instantaneously, and soft-deleted lectures are held in the Recycle Bin for 30 days before automated retention purge cleans both database rows and disk files.",
    )

    add_sec_heading(doc, "4.2.6 Lecture Detail Workspace: Transcript, Notes, Share & Recycle Bin Components", level=3)
    add_para(
        doc,
        "The core editorial and student-reading experience lives inside LectureDetailPage.tsx (/lectures/:lectureId) and its specialized child components:",
    )
    add_bullet(
        doc,
        "Teacher Transcript Editor (TranscriptWorkspace.tsx): ",
        "Displays a live processing stage stepper via SSE (/api/v1/lectures/:id/events) until REVIEW_REQUIRED is reached. Once ready, teachers inspect timestamped segments (startMs–endMs), edit misrecognized Hindi/Hinglish/English words inline, rename diarized speakers (PATCH /transcript/speakers/:speakerId), and commit a new immutable TranscriptVersion via POST /transcript/versions with optimistic concurrency checks.",
    )
    add_bullet(
        doc,
        "Teacher Structured Notes Draft Editor & Manual Publish Gate (NotesWorkspace.tsx): ",
        "Presents structured sections (title, overview, keyPoints, definitions, methods, examples, qaRecap) in an editable draft workspace. Teachers can trigger AI regeneration from the verified transcript (POST /notes/generate), save manual edits as a TEACHER_EDIT NotesVersion (POST /notes/versions), preview the student view (GET /preview), and explicitly click Publish (POST /publish) to release the lecture to enrolled students.",
    )
    add_bullet(
        doc,
        "Student Published Reader & Multi-Format Export (LectureDetailPage.tsx): ",
        "For enrolled students, edit and publish controls are stripped by RoleGate. Students read the verified transcript and structured notes, stream audio via HTTP 206 range requests (when enabled), and download formatted study guides via GET /exports/transcript and /exports/notes in TXT, Markdown, DOCX, or PDF.",
    )
    add_bullet(
        doc,
        "Public Share Link View (SharedLecturePage.tsx & ShareLinksPanel.tsx): ",
        "Teachers create labeled share links (POST /share-links) whose raw token is shown once and stored as a SHA-256 hash. Unauthenticated visitors opening /shared/:token view the published notes and transcript read-only; revoking the link (DELETE /share-links/:id) immediately returns an unavailable state on reload.",
    )
    add_bullet(
        doc,
        "30-Day Recycle Bin (RecycleBinPage.tsx): ",
        "Soft-deleting a lecture (DELETE /lectures/:id) records preTrashPublicationStatus and sets purgeAfter to 30 days ahead, immediately hiding it from students. Owners and Admins can restore lectures via POST /lectures/:id/restore before the retention purge worker permanently removes them.",
    )

    add_sec_heading(doc, "4.2.7 Operational Hardening, Backup, and Retention Purge", level=3)
    add_para(
        doc,
        "To support self-hosted institutional operation, Slate includes operational hardening documented in README.md and implemented in apps/worker/src/retention-purge.ts. Rate limiters protect /api/v1/auth/login, upload initialization, export generation, and /api/v1/shared/:token routes against abuse. The background retention purge worker periodically queries lectures where publicationStatus='TRASHED' and purgeAfter <= NOW(), deletes associated audio and export files from STORAGE_ROOT via @slate/storage, and removes the database records cleanly. Administrators can also follow the documented PostgreSQL pg_dump + STORAGE_ROOT snapshot backup and asset consistency verification runbook.",
    )

    # 4.3 REST API Reference Table
    add_sec_heading(doc, "4.3 Complete REST API Endpoint Reference", level=2)
    add_para(
        doc,
        "Table 4.2 documents the complete set of REST API endpoints implemented across apps/api/src/routes/*.ts, mounted under /api/v1.",
    )
    add_styled_table(
        doc,
        ["Method & Route", "Role Access", "Purpose"],
        [
            ["GET /api/v1/health", "Public", "Liveness and readiness check for API, PostgreSQL, and Redis/Valkey."],
            ["POST /api/v1/auth/login | /logout", "Public / Auth", "Authenticate user with Argon2id + issue HttpOnly session cookie; revoke session."],
            ["GET /api/v1/auth/me | POST /change-password", "Authenticated", "Return current actor profile/CSRF state; rotate password (min 12 chars)."],
            ["GET /api/v1/academics/my-subjects", "Teacher / Student", "Return subjects scoped to teacher assignments or student enrollments."],
            ["GET|POST|PATCH /api/v1/admin/users", "Admin", "List/filter user directory, provision accounts, update status, reset passwords."],
            ["GET|POST|PATCH /api/v1/admin/courses|semesters|subjects", "Admin", "CRUD operations for the academic hierarchy (Course -> Semester -> Subject)."],
            ["GET|POST|DELETE /api/v1/admin/assignments|enrollments", "Admin", "Manage TeacherAssignments and StudentEnrollments."],
            ["GET|POST|PATCH /api/v1/admin/providers (+/:id/test)", "Admin", "Manage AI provider configs (secretReference only) and test connectivity."],
            ["GET /api/v1/admin/jobs (+/:runId/retry)", "Admin", "Monitor BullMQ ProcessingRuns and safely retry failed jobs."],
            ["GET /api/v1/admin/system/health | /audit-events", "Admin", "Inspect DB/Redis latency & uptime; query paginated AuditEvent logs."],
            ["POST /api/v1/lectures/uploads (+/:id/content|complete)", "Teacher / Admin", "Initialize upload session, stream audio bytes, validate via FFprobe & enqueue."],
            ["GET /api/v1/lectures | /:lectureId | /:lectureId/events", "Scoped Auth", "List/search scoped lectures, fetch detail, or subscribe to SSE job progress."],
            ["GET|POST|PATCH /api/v1/lectures/:lectureId/transcript*", "Teacher / Admin", "Fetch transcript versions, save edited version (409 guard), rename speakers."],
            ["GET|POST|PATCH /api/v1/lectures/:lectureId/notes*", "Teacher / Admin", "Fetch notes versions, trigger LLM generation, save teacher-edited notes."],
            ["POST /api/v1/lectures/:lectureId/publish | /unpublish", "Teacher / Admin", "Manually publish approved lecture to Student Library or revert to unpublished."],
            ["GET /api/v1/lectures/:lectureId/exports/transcript|notes", "Scoped Auth", "Export verified transcript or notes as TXT, MD, DOCX, or PDF."],
            ["GET|POST|DELETE /api/v1/lectures/:lectureId/share-links*", "Teacher / Admin", "Create revocable SHA-256 share links and revoke active links immediately."],
            ["DELETE /api/v1/lectures/:id | POST /:id/restore | GET /recycle-bin", "Owner / Admin", "Soft-delete to 30-day Recycle Bin, restore lecture, or list trashed items."],
            ["GET /api/v1/shared/:token", "Public", "Unauthenticated read-only access to a published lecture via valid share token."],
            ["GET|POST /api/v1/notifications (+/read-all|/:id/read)", "Authenticated", "Fetch owner notifications and mark individual or all alerts as read."],
        ],
        col_widths=[2.45, 1.05, 2.8],
        caption="Table 4.2: Complete REST API Endpoint Reference (/api/v1)",
        font_size=8.3,
    )

    # 4.4 Complete Dashboard & Feature Walkthrough (ALL 16 screenshots)
    add_sec_heading(doc, "4.4 Complete Dashboard and Feature Walkthrough", level=2)
    add_para(
        doc,
        "This section presents a complete visual and technical walkthrough of the live Slate web application across all 16 captured interface screens, following the institutional workflow from authentication and administrative setup through teacher lecture upload/review to student delivery.",
    )

    screenshots = [
        (
            "01_login_ui.png",
            "Figure 4.1: Slate Institutional Sign-In Interface (/login)",
            "The LoginPage (/login) presents a focused, centered authentication card titled 'Sign in to Slate — Institutional lecture transcripts & study notes'. It provides an Institutional email input (name@institution.edu), a Password input with a visibility toggle icon, and a primary 'Sign in' action button. Upon submission, the client posts credentials to POST /api/v1/auth/login; the Express API verifies the Argon2id hash, creates a PostgreSQL Session, sets an HttpOnly session cookie, and redirects either to /change-password (if mustChangePassword is true) or to the role-scoped /dashboard.",
        ),
        (
            "02_admin_dashboard.png",
            "Figure 4.2: Institution Administrator Dashboard (/dashboard)",
            "After signing in as admin@slate.local, DashboardPage renders the persistent left icon navigation rail (AppShell.tsx), top header with Notification Bell, 'Institution Admin' badge (ADMIN), and Sign out button. Three summary cards highlight Academic Workspace (showing active scoped subjects such as BCA123 · ada), Audio & Transcripts (supported formats WAV, MP3, M4A, OGG up to 2 hours), and Study Notes & Publishing. Quick Resources & Shortcuts at the bottom provide one-click navigation to Lecture Library, Upload Audio, Recycle Bin, and AI Providers.",
        ),
        (
            "05_academics_structure.png",
            "Figure 4.3: Academic Structure Configuration (/admin/academics)",
            "AdminAcademicsPage (/admin/academics) exposes five tabbed views corresponding to Slate’s relational hierarchy: Courses, Semesters, Subjects, Teacher Assignments, and Student Enrollments. In the Courses tab shown, Administrators enter a Course code, Title, and optional Description to invoke POST /api/v1/admin/courses, and view active courses with Archive controls.",
        ),
        (
            "03_admin_user_assign.png",
            "Figure 4.4: User Provisioning and Account Directory (/admin/users)",
            "AdminUsersPage (/admin/users) allows Administrators to provision Teacher, Student, and Admin accounts with Full name, Institutional email, Role selector, Initial status (Invited or Active), and a Temporary password (minimum 12 characters). The Account directory below supports filtering by role and status, live search by name or email, and per-user Reset Password and Disable actions backed by /api/v1/admin/users.",
        ),
        (
            "04_admin_id_management.png",
            "Figure 4.5: Profile and Security Credential Management (/profile)",
            "ProfilePage (/profile) displays the authenticated user’s Display name, Email, Role badge, Account status (ACTIVE), and Last sign-in timestamp. The Change password card enforces a minimum 12-character policy and submits Current password and New password to POST /api/v1/auth/change-password, rotating the Argon2id hash and logging an AuditEvent.",
        ),
        (
            "09_ai_provider_config.png",
            "Figure 4.6: AI & Processing Providers Registry (/admin/providers)",
            "AdminProvidersPage (/admin/providers) enforces Slate’s zero-secret-leakage guarantee ('Raw secrets are never saved or displayed'). Administrators register STT, DIARIZATION, LLM, and AUDIO_PREPROCESSING adapters using an environment variable Secret Reference (e.g., OPENAI_API_KEY) and non-secret JSON parameters. The table below lists configured providers (such as Mock STT, Mock Diarization, Mock LLM, and Local FFmpeg Audio Preprocessor) with Test connectivity, Disable, and Make default controls.",
        ),
        (
            "06_system_health.png",
            "Figure 4.7: Live Infrastructure System Health Monitor (/admin/health)",
            "AdminHealthPage (/admin/health) queries GET /api/v1/admin/system/health to display real-time readiness cards for Overall status (Operational, API uptime in seconds), PostgreSQL (healthy, latency in ms), and Redis/Valkey (healthy, latency in ms), with a manual Refresh button for IT Operations.",
        ),
        (
            "07_processing_job_management.png",
            "Figure 4.8: BullMQ Processing Jobs Management Console (/admin/jobs)",
            "AdminJobsPage (/admin/jobs) lists asynchronous ProcessingRun records across all subjects, showing Lecture title, Stage & Progress (e.g., REVIEW_REQUIRED 100%, FAILED), Run Status badge (SUCCEEDED, FAILED), Attempt count, sanitized Error/Message (e.g., HTTP 429 temporary failure), a Status filter dropdown, and a 'Retry job' button (POST /api/v1/admin/jobs/:runId/retry).",
        ),
        (
            "08_audit_logs.png",
            "Figure 4.9: Append-Only Security & Lifecycle Audit Logs (/admin/audit-events)",
            "AdminAuditEventsPage (/admin/audit-events) provides an immutable audit trail queried from PostgreSQL AuditEvent records. Operators can filter by Action (e.g., AUTH_LOGIN_SUCCEEDED, AUTH_LOGOUT) or Resource type (e.g., USER, SESSION), inspect exact timestamps, actor emails, resource IDs, and correlation Request IDs, and paginate through historical events.",
        ),
        (
            "10_teacher_dashboard.png",
            "Figure 4.10: Teacher Workspace Dashboard (/dashboard)",
            "Signed in as Dev Siwach (TEACHER), DashboardPage scopes the workspace to the teacher’s assigned subjects (BCA123 · ada) and displays an unread badge count ('5') on the top-right Notification Bell. Role-specific cards guide the teacher through reviewing the course roster, uploading lecture audio, refining transcripts, and publishing verified study notes.",
        ),
        (
            "11_teacher_notifications.png",
            "Figure 4.11: Teacher Notification Bell Popover",
            "Clicking the Notification Bell opens NotificationBell.tsx, which fetches GET /api/v1/notifications and displays PROCESSING_READY ('Lecture ready for review') and PROCESSING_FAILED alerts with timestamps. Teachers can click 'Mark read', 'Mark all read', or 'Open lecture' to jump directly to /lectures/:lectureId for editorial review.",
        ),
        (
            "12_teacher_upload_button.png",
            "Figure 4.12: Teacher Lectures List and Upload Entry (/lectures)",
            "LecturesPage (/lectures) provides a full-text keyword search bar ('Search Hindi, Hinglish, or English keywords...'), Subject filter, Publication status filter (Draft / Published / Unpublished), and the primary 'Upload Lecture' button. Lecture cards display course/semester/subject breadcrumbs, teacher name, duration, and status badges (PUBLISHED, COMPLETED).",
        ),
        (
            "13_teacher_lecture_upload.png",
            "Figure 4.13: Teacher Audio-Only Lecture Upload Form (/lectures/new)",
            "UploadLecturePage (/lectures/new) restricts uploads to assigned subjects and audio-only formats (WAV, MP3, M4A, AAC, WebM, OGG/Opus up to 2 hours). Teachers select the Subject, enter a Lecture title, choose a Spoken language hint (Auto, Hindi, English, Hinglish), optionally set a Lecture date and Topic summary, attach an audio file, and submit to initiate the two-step upload and FFprobe validation.",
        ),
        (
            "14_lecture_workspace_upload.png",
            "Figure 4.14: Administrator Support Upload View (/lectures/new)",
            "Consistent with @slate/domain’s canUploadLecture() policy, Institution Administrators also have access to /lectures/new for institutional support uploads (uploading archival or faculty-provided recordings on behalf of a subject), with the full admin navigation rail visible on the left.",
        ),
        (
            "15_lectures_list.png",
            "Figure 4.15: Institutional Lectures Repository View (/lectures)",
            "The Administrator view of LecturesPage (/lectures) displays all institutional lectures across courses and semesters with their current publication and processing badges, enabling admins to inspect lecture status, preview notes, or manage trashed items.",
        ),
        (
            "16_student_dashboard.png",
            "Figure 4.16: Student Study Portal Dashboard (/dashboard)",
            "Signed in as Adarsh (STUDENT), DashboardPage presents a clean, read-only study portal scoped strictly to the student’s ACTIVE enrollments. It displays 'Your Subjects' (BCA123 · ada — 2 lectures), 'Published Lectures' with audio duration and teacher attribution, a top-right search bar ('Search lectures & notes...'), and Quick Resources & Shortcuts for Lecture Library, Latest Study Notes, Enrolled Subjects, and Profile & Security. Draft and trashed lectures never appear in this portal.",
        ),
    ]

    for idx, (fname, cap, desc) in enumerate(screenshots):
        if idx > 0:
            doc.add_page_break()
        img_path = os.path.join(SHOT_DIR, fname)
        add_figure(doc, img_path, cap, width_inches=6.2)
        add_para(doc, desc)

    # 4.5 Testing & Verification
    add_sec_heading(doc, "4.5 Testing and Verification Summary", level=2)
    add_para(
        doc,
        "All code quality checks, unit tests, live integration tests, and end-to-end browser acceptance suites were executed after the final Milestone 10 edits (logged in IMPLEMENTATION_STATUS.md). No fabricated benchmarks or unverified metrics are reported; Table 4.3 summarizes the exact observed verification results.",
    )
    add_styled_table(
        doc,
        ["Verification Suite", "Scope & Runtime Environment", "Observed Result"],
        [
            ["Code Quality Gates", "format:check (Prettier), type-check (TS 5.9.3 across 9 packages), lint (ESLint), build (Vite + 9 packages)", "Passed (0 errors)"],
            ["Unit Tests (Vitest)", "@slate/config (6), contracts (4), domain (6), storage (2), providers (7), database (2), web (17), worker (2), api (27)", "73 tests passed across 26 files"],
            ["Integration Tests", "Live PostgreSQL 18.6 + Valkey 9.0.7 + FFmpeg/FFprobe 9.0.2 (@slate/api: 9 files; @slate/worker: 4 files)", "14 tests passed across 13 files"],
            ["Playwright E2E (Chromium)", "Full-stack browser suite (e2e/slate.e2e.spec.ts: E2E-01 through E2E-06) with live API, Worker, DB, and Valkey", "6 E2E suites passed"],
        ],
        col_widths=[1.5, 3.0, 1.8],
        caption="Table 4.3: Verified Build, Unit, Integration, and E2E Test Summary",
        font_size=9.0,
    )

    add_styled_table(
        doc,
        ["E2E ID", "Acceptance Scenario Verified in Playwright Chromium"],
        [
            ["E2E-01", "Admin tests provider connectivity, registers STT adapter, provisions Teacher & Student accounts, builds Course -> Semester -> Subject -> Assignment -> Enrollment; Teacher completes mandatory first-login password change."],
            ["E2E-02", "Teacher upload rejects MP4 video container via FFprobe, accepts valid WAV audio, waits for BullMQ + FFmpeg worker to reach REVIEW_REQUIRED, clears PROCESSING_READY notification, edits Transcript (v2) and Notes (TEACHER_EDIT v2)."],
            ["E2E-03", "Student cannot list or fetch DRAFT lecture (403/404); Teacher explicitly publishes lecture; Student refreshes Study Library and views published transcript & notes read-only without edit/publish controls."],
            ["E2E-04", "Teacher creates revocable public ShareLink; unauthenticated incognito browser views shared lecture; Teacher revokes link; incognito reload displays 'Shared Lecture Unavailable'."],
            ["E2E-05", "Teacher soft-deletes lecture to Recycle Bin; Student confirms lecture disappears from Study Library; Teacher restores lecture from Recycle Bin; Student confirms lecture reappears."],
            ["E2E-06", "Admin filters FAILED ProcessingRuns in /admin/jobs, inspects sanitized error message without secret leakage, clicks 'Retry job', and verifies lecture recovers to REVIEW_REQUIRED."],
        ],
        col_widths=[0.8, 5.5],
        caption="Table 4.4: Playwright End-to-End Acceptance Test Suite (E2E-01 .. E2E-06)",
        font_size=8.8,
    )

    add_sec_heading(doc, "4.5.1 Package-Level Unit and Live Integration Test Coverage", level=3)
    add_para(
        doc,
        "Beyond end-to-end browser acceptance tests, Slate’s 73 unit tests (26 files) and 14 live integration tests (13 files) verify every layer independently. Unit tests cover configuration parsing (@slate/config: 6), Zod DTO validation (@slate/contracts: 4), RBAC policies & state machines (@slate/domain: 6), private storage checksums (@slate/storage: 2), provider normalization & notes schema repair (@slate/providers: 7 across 2 files), database helpers (@slate/database: 2), React UI components (@slate/web: 17 across 6 files), worker pipeline logic (@slate/worker: 2), and API route/crypto/audit handlers (@slate/api: 27 across 12 files).",
    )
    add_para(
        doc,
        "Live integration tests execute against real PostgreSQL 18.6, Valkey 9.0.7, and FFmpeg/FFprobe 9.0.2 instances across 9 API suites (auth, academics, lectures, processing, transcript, notes, publication-search, share-recycle, providers-notifications) and 4 worker suites (worker, transcript-pipeline, notes-pipeline, retention-purge), ensuring database constraints, GIN indexes, BullMQ leases, and disk cleanup behave identically in production.",
    )

    # 4.6 Comparative Analysis
    add_sec_heading(doc, "4.6 Comparative Analysis with Existing Platforms", level=2)
    add_para(
        doc,
        "Table 4.5 compares Slate against two widely used commercial alternatives—Otter.ai [3] (automated meeting transcription) and Panopto [4] (enterprise lecture capture)—across institutional governance, editorial control, and deployment flexibility.",
    )
    add_styled_table(
        doc,
        ["Parameter", "Otter.ai [3]", "Panopto [4]", "SLATE (Our Platform)"],
        [
            ["Access Control", "Individual or workspace accounts; shared links.", "Institutional LMS or portal video login.", "Centralized RBAC (Admin, Teacher, Student) tied to subject enrollment [14]."],
            ["Academic Hierarchy", "Flat folders and meeting groups; no semester tree.", "Course folders focused on video libraries.", "Six-level hierarchy: Institute -> Dept -> Course -> Semester -> Subject -> Lecture."],
            ["Teacher Review Gate", "Automated transcripts & summaries shared directly.", "Auto-captions published with video unless edited.", "Mandatory two-stage teacher review of both transcripts and draft AI notes."],
            ["Structured Study Notes", "General meeting bullet summaries and action items.", "Video search and time-stamped user bookmarks.", "Topic-based academic notes (overview, key points, definitions, methods, examples, Q&A)."],
            ["Revision & Republication", "Direct live edits without draft/published separation.", "Caption file replacement on hosted video.", "Versioned DRAFT/CURRENT states with 409 concurrency guard & manual publish."],
            ["Hosting & Data Control", "Vendor-hosted cloud SaaS only.", "Vendor cloud or enterprise video server.", "Self-hostable on institutional servers with protected storage & 30-day Recycle Bin."],
            ["AI Provider Flexibility", "Proprietary vendor speech and summary models.", "Built-in platform ASR engine.", "Replaceable STT, Diarization & LLM adapters (local GPU / whisper-cli or cloud APIs)."],
            ["Cost & Licensing", "Per-user commercial subscription tiers with limits.", "Enterprise campus licensing contract.", "Open institutional deployment using local campus GPUs or configurable APIs."],
        ],
        col_widths=[1.25, 1.5, 1.55, 2.0],
        caption="Table 4.5: Comparative Analysis of Slate vs. Otter.ai and Panopto",
        font_size=8.5,
    )
