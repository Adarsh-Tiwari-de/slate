# 01 — Product Requirements Document (PRD)

## 1. Overview

Slate is an institution-oriented web application that converts recorded lectures into teacher-reviewed transcripts and structured study notes. It reduces the manual effort of producing accessible, searchable lecture materials while keeping teachers in control of the final content.

### 1.1 Problem

Lecture recordings are difficult to revisit, search and study from. Manual transcription is time-consuming. Automatically generated transcripts can contain recognition errors, poor speaker attribution and formatting problems. Students need reliable, structured materials; teachers need an efficient review and publication workflow.

### 1.2 Product goals

1. Let authorized teachers upload lecture audio with academic metadata.
2. Produce a detailed, near-verbatim transcript in Hindi, English or Hinglish.
3. Attribute speech to speakers and attach timestamps where the provider supports them.
4. Improve intelligibility through conservative audio preprocessing.
5. Generate useful structured notes from the transcript.
6. Give teachers an editor to correct transcript and notes.
7. Publish approved materials to the appropriate students.
8. Make published lectures searchable and downloadable.
9. Provide controlled share links that remain valid until revoked.
10. Provide administrative oversight, auditability and reliable job recovery.

### 1.3 Out of scope for the MVP

- Video upload, video playback or video summarization.
- Live classroom recording or real-time transcription.
- Student audio uploads.
- Automatic publication without teacher approval.
- Student editing of teacher transcripts/notes.
- Payments, subscriptions or public self-service registration.
- Voice cloning, synthetic teacher speech or generation of teacher audio.
- Full LMS replacement, attendance, grading or assignment submission.
- Separate IT role; Admin performs institution administration.
- Guaranteed perfect diarization in overlapping/noisy audio.
- Automatic translation of the transcript into a different language as the default behavior.

## 2. Roles and permissions

### 2.1 Student

A student can:
- Sign in using institution-created credentials.
- View their dashboard and enrolled academic structure.
- Browse published lectures for courses/semesters/subjects they are authorized to access.
- Search published lecture titles, descriptions and transcript text within their access scope.
- Open a published lecture and read its transcript and notes.
- Navigate transcript segments by timestamp.
- Download permitted transcript/notes exports.
- Open a valid share link if they possess it and the link has not been revoked or expired by an explicitly configured policy.

A student cannot:
- Upload audio.
- Edit transcripts or notes.
- Publish or unpublish lectures.
- See draft, processing, failed or deleted lectures.
- See administrative settings, audit logs or provider credentials.
- Enumerate other students or private teacher content.

### 2.2 Teacher

A teacher can:
- Sign in using an account created by Admin.
- View lectures they own and lectures explicitly assigned to them.
- Create a lecture by uploading audio and entering required metadata.
- See processing stage, progress where measurable, queue state and failure information.
- Retry an eligible failed job.
- Open and edit the generated transcript.
- Rename speaker labels (for example, Speaker 1 → Teacher, Student 1).
- Correct text and punctuation while preserving timestamps/speaker metadata where possible.
- Generate or regenerate notes from the current transcript.
- Edit notes.
- Save drafts.
- Preview student-facing content.
- Publish, unpublish or republish their own lecture.
- Create and revoke share links for their own lecture.
- Search and filter their own lectures.
- Download transcript and notes.
- Soft-delete their own lecture and restore it while it remains in the recycle bin.
- View a processing failure and submit it for Admin attention.

A teacher cannot:
- Create Admin accounts.
- Change institution-wide AI credentials or provider settings.
- Permanently delete a lecture before the retention period unless an explicitly approved admin operation is added.
- Access another teacher's private drafts unless assigned or granted an Admin permission.

### 2.3 Admin

Admin combines institution and IT administration for the prototype. Admin can:
- Create, edit, deactivate and reset accounts.
- Create and manage courses, semesters and subjects.
- Enroll students and assign teachers to academic units.
- View institution-wide lecture/job status and operational failures.
- Configure AI provider selection and credentials/settings.
- Configure safe processing limits and storage settings.
- View audit logs.
- Restore any soft-deleted lecture.
- Perform retention-driven permanent deletion after 30 days.
- View failure details needed for support without exposing provider secrets.
- Revoke any share link for incident response.
- Manage institution-level settings.

Admin should not be able to read secret values after they are stored. The UI may show provider name, credential configured/not configured, last updated time and masked suffix only.

## 3. Academic hierarchy and access model

The canonical hierarchy is:

```text
Institution
  └── Course
       └── Semester
            └── Subject
                 └── Lecture
```

A course is a program/degree track (for example, BCA). A semester belongs to a course. A subject belongs to a semester. A lecture belongs to a subject and records the semester through that relationship. Avoid duplicating semester identifiers on lecture unless a denormalized snapshot is justified.

Access:
- A student sees a lecture when the student is actively enrolled in the relevant course/semester scope and the lecture is published.
- A teacher sees lectures they own or are explicitly assigned to.
- Admin can access institution-wide records for administration.
- A share link is a separate access grant. It must be unguessable, revocable and scoped to one lecture. A link must not expose draft content.
- All access checks occur server-side. Hiding a button is not authorization.

## 4. Core user journeys

### Journey A — Admin setup

1. Admin signs in.
2. Admin creates course.
3. Admin creates semesters within the course.
4. Admin creates subjects within semesters.
5. Admin creates teacher accounts and assigns them to subjects/courses.
6. Admin creates student accounts and enrolls them.
7. Admin configures one or more AI providers and chooses the active provider policy.
8. Admin verifies storage, Redis and worker health.

Acceptance:
- Duplicate course/semester/subject relationships are prevented.
- Deactivated users cannot sign in.
- Password reset does not reveal the previous password.
- Provider secrets never appear in API responses or logs.

### Journey B — Teacher uploads lecture

1. Teacher opens “New Lecture”.
2. Teacher selects audio file.
3. Teacher enters title, subject, lecture date, semester (the selected subject should determine semester), and optional description.
4. Server validates role, subject assignment, metadata, file size and file signature.
5. Server creates a lecture record in `UPLOADED`/`QUEUED` state and stores the file privately.
6. Server enqueues a processing job and returns a lecture/job identifier immediately.
7. UI navigates to lecture processing page and subscribes/polls for status.
8. Worker processes the recording asynchronously.
9. Teacher sees stage updates and can leave the page without interrupting processing.

Required metadata:
- Title — required.
- Subject — required.
- Lecture date — required.
- Semester — required in the UI if not derivable from subject; server must validate subject's semester.
- Description — optional.
- Original audio — required.

### Journey C — Transcript and notes review

1. Worker completes transcription and saves segments.
2. Worker generates notes based on transcript content.
3. Lecture enters `REVIEW_REQUIRED`.
4. Teacher opens review workspace.
5. Teacher edits transcript text and speaker labels.
6. Teacher saves changes; server creates a revision/version.
7. Teacher generates or regenerates notes from the latest saved transcript.
8. Teacher edits notes.
9. Teacher previews the student view.
10. Teacher publishes explicitly.

Acceptance:
- The system retains the original machine transcript separately from the teacher-edited version or preserves immutable revisions.
- Notes generation records which transcript revision it used.
- Regenerating notes must not overwrite teacher edits without explicit confirmation.
- Publishing is blocked until transcript and notes are in a valid reviewable state. If product policy allows notes to be optional, that must be an explicit setting; default is both transcript and notes required.
- Every publish/unpublish action is audited.

### Journey D — Student access

1. Student signs in.
2. Student sees published lectures within enrollment scope.
3. Student filters by course/semester/subject/date.
4. Student opens a lecture.
5. Student reads notes and transcript.
6. Student clicks a transcript segment to seek to the corresponding audio time, if playback is enabled for student access.
7. Student downloads allowed exports.

Audio playback is a proposed default, not an explicitly confirmed requirement. If enabled, it must use an authorized streaming endpoint and must not expose storage paths.

### Journey E — Share link

1. Teacher creates a share link for a published lecture.
2. Server generates a cryptographically random token; only a hash is stored.
3. Link opens a read-only student-facing lecture view.
4. Link remains active until teacher revokes it.
5. Teacher can see creation date, last-used date and revocation state.
6. Admin can revoke any link.

Default link behavior:
- No edit permissions.
- No draft visibility.
- No directory listing or adjacent lecture access.
- Optional password/expiry can be added later but is not required by the agreed rule. Do not add a mandatory automatic expiry that contradicts “active until teacher revokes.”

### Journey F — Delete and restore

1. Teacher deletes a lecture they own.
2. Lecture becomes soft-deleted and disappears from normal teacher/student lists.
3. Admin and original teacher can see it in the recycle bin.
4. Either authorized actor can restore it during the 30-day retention period.
5. At 30 days, a scheduled retention worker permanently deletes the record and associated audio/derived files, subject to audit-retention policy.
6. Permanent deletion is audited.

Do not cascade-delete academic structure or user accounts when a lecture is deleted.

## 5. Functional requirements

| ID | Requirement | Priority |
|---|---|---|
| FR-001 | Role-based sign-in for Student, Teacher and Admin | Must |
| FR-002 | Admin-managed account creation and password reset | Must |
| FR-003 | Course → Semester → Subject hierarchy | Must |
| FR-004 | Student enrollment and teacher assignment | Must |
| FR-005 | Audio-only lecture upload | Must |
| FR-006 | Required lecture metadata and optional description | Must |
| FR-007 | Async job queue for transcription and notes | Must |
| FR-008 | Hindi, English and Hinglish recognition support | Must |
| FR-009 | Detailed near-verbatim transcript | Must |
| FR-010 | Speaker labels and segment timestamps | Must |
| FR-011 | Preserve relevant student questions and teacher answers | Must |
| FR-012 | Conservative background-noise suppression | Must |
| FR-013 | Teacher transcript editor and speaker renaming | Must |
| FR-014 | Structured AI notes generation | Must |
| FR-015 | Teacher notes editor | Must |
| FR-016 | Explicit teacher approval and publication | Must |
| FR-017 | Student access limited to published authorized content | Must |
| FR-018 | Search and filters for authorized lectures | Must |
| FR-019 | Transcript and notes downloads | Must |
| FR-020 | Share links active until revoked | Must |
| FR-021 | Soft-delete and recycle bin | Must |
| FR-022 | Restore by Admin or original teacher | Must |
| FR-023 | Permanent deletion after 30 days | Must |
| FR-024 | Audit logs for security and content lifecycle events | Must |
| FR-025 | Admin AI provider configuration | Must |
| FR-026 | Failed-job retry and Admin escalation | Must |
| FR-027 | Processing status, progress/stage and useful ETA where possible | Must |
| FR-028 | Notifications for completion/failure | Should |
| FR-029 | Optional non-verbal sound labels | Could |
| FR-030 | Optional audio playback synchronized with transcript | Proposed |

## 6. Non-functional requirements

### Reliability
- A browser refresh or navigation must not cancel a queued job.
- A worker crash must not silently lose the job.
- Jobs must be idempotent or guarded against duplicate output.
- Failed jobs must preserve enough diagnostic context for support without logging secrets or raw audio.
- Queue retries must be bounded and use backoff.

### Performance
- Upload endpoint should return after durable storage and queue acceptance, not after transcription.
- List endpoints must paginate.
- Transcript retrieval must support large segment counts without rendering the entire lecture as one giant DOM node.
- Long processing work must not block the API event loop.
- Search should be indexed and scoped to the caller's authorization.

### Accessibility/usability
- Keyboard-accessible controls and visible focus.
- Semantic headings, labels and form errors.
- Responsive layouts for laptop/tablet/mobile.
- Processing states must be understandable without relying only on color.
- Transcript timestamps should be keyboard operable.

### Maintainability
- Modular monolith.
- Provider interfaces.
- Shared request/response validation.
- Database migrations committed.
- Automated tests for critical policies.
- Structured logs and documented local setup.

## 7. Publication state machine

```text
DRAFT
  └─ upload accepted → QUEUED
       └─ worker starts → PREPROCESSING
            └─ audio ready → TRANSCRIBING
                 └─ transcript ready → GENERATING_NOTES
                      └─ notes ready → REVIEW_REQUIRED
                           ├─ teacher edits → REVIEW_REQUIRED
                           └─ teacher publishes → PUBLISHED
                                ├─ teacher unpublishes → REVIEW_REQUIRED
                                └─ teacher deletes → TRASHED

Any active processing state:
  └─ unrecoverable failure → FAILED
       └─ authorized retry → QUEUED

TRASHED:
  ├─ restore before 30 days → prior valid state (normally DRAFT or PUBLISHED)
  └─ retention deadline → PERMANENTLY_DELETED
```

Store publication status separately from processing status if necessary. A lecture can be published and later unpublish; processing status should not be overloaded to represent publication.

## 8. Acceptance criteria for MVP

The MVP is accepted only when:
- Admin can set up an academic hierarchy and accounts.
- Teacher can upload a valid audio file and see asynchronous processing.
- A configured real provider can produce transcript segments with text, timestamps and speaker labels or clearly report unsupported metadata.
- Hindi, English and code-switched sample recordings are represented in test fixtures.
- Notes are generated from the transcript and linked to its revision.
- Teacher can edit and publish.
- Student can view only published content they are authorized to access.
- Share link works until revoked and cannot reveal drafts.
- Soft delete, restore and 30-day purge work.
- Audit records exist for important actions.
- No secret or raw audio appears in logs.
- Automated tests cover role boundaries, ownership, publication, share tokens, deletion and worker retry.
