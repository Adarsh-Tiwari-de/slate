# 06 — Frontend UX and Screen Specification

## 1. Product experience principles

Slate should feel like a polished academic productivity tool: calm, clear, efficient and trustworthy. The interface must emphasize lecture status, teacher review and student readability. Avoid a generic admin-template appearance.

### Visual direction
- Neutral light/dark-compatible foundation.
- Clear typographic hierarchy and generous spacing.
- One restrained primary accent; status colors used consistently.
- Dense data tables only in admin/management contexts.
- Student reading view optimized for long-form content.
- Teacher review workspace optimized for editing and navigation.
- Avoid unnecessary animations; use motion only for state transitions.
- Ensure responsive behavior and accessible contrast.

Use a small design token system:
- color: background, surface, elevated surface, text, muted text, border, primary, success, warning, danger.
- spacing scale.
- radius scale.
- typography scale.
- focus ring.
- shadows.
Do not scatter arbitrary colors or spacing values across components.

## 2. Navigation by role

### Student navigation
- Dashboard
- Lectures
- Subjects / academic structure
- Notifications
- Profile

### Teacher navigation
- Dashboard
- My Lectures
- New Lecture
- Subjects
- Recycle Bin
- Notifications
- Profile

### Admin navigation
- Overview
- Courses
- Semesters
- Subjects
- Users
- Enrollments / Assignments
- Lectures / Processing Jobs
- AI Providers
- Audit Logs
- System Health
- Settings

Navigation items must be filtered by role, but every route must still be server-authorized.

## 3. Required screens

### 3.1 Authentication
- Sign-in form with email and password.
- Loading and error states.
- Forced password change screen.
- No public sign-up link.
- Clear account-disabled and invalid-credential messaging without account enumeration.
- Password visibility toggle.
- Keyboard support and accessible labels.

### 3.2 Student dashboard
- Welcome header.
- Recently published lectures.
- Recent subjects.
- Search input.
- Quick filters.
- Empty state for no enrollment/no published content.
- Do not show drafts or processing jobs.

### 3.3 Teacher dashboard
- Summary cards: total lectures, processing, review required, published, failed.
- Recent lectures table/list.
- “New Lecture” primary action.
- Filters by subject/status/date.
- Clear failed-job action and retry where eligible.
- Do not imply an ETA when the system cannot estimate it.

### 3.4 New lecture/upload
Fields:
- Audio file picker/drop zone.
- Title (required).
- Subject (required).
- Semester (derived from subject or displayed read-only; if selectable, validate relationship).
- Lecture date (required).
- Description (optional).
- Upload progress.
- File details: name, size, duration once inspected.
- Validation messages.
- Cancel before processing begins.

Do not start processing until upload completion and server validation succeed. Show the 2-hour duration limit before upload. Show configured file-size limit from server config.

### 3.5 Processing page
- Lecture title and metadata.
- Processing state and stage.
- Progress bar only when meaningful.
- Stage list: upload validation, audio preparation, transcription, speaker identification, notes generation, ready for review.
- Elapsed time.
- ETA only if reliable; otherwise “Processing time varies”.
- Retry action only for failed eligible jobs.
- Safe error message and support reference ID.
- User can navigate away; job continues.
- Do not show model chain-of-thought or raw provider diagnostics.

### 3.6 Teacher review workspace
Recommended layout:
- Header: title, subject/date, processing status, save state.
- Main tab or split view: Transcript / Notes / Preview.
- Transcript list with timestamp, speaker badge and text editor.
- Speaker management panel.
- Search transcript.
- Audio player only if playback is included.
- Notes structured editor.
- “Save draft” and “Publish” actions.
- Publish confirmation summarizing what students will see.
- Unsaved-changes guard.
- Version history panel with timestamp, author and source.

### 3.7 Student lecture page
- Lecture title, subject, lecture date, teacher name if policy allows.
- Notes as primary study surface.
- Transcript as a separate section/tab.
- Search within transcript.
- Timestamp navigation.
- Download actions.
- Share-link view should use the same read-only page but not expose institutional navigation or other data.
- Never render unpublished content.

### 3.8 Lecture library/search
Filters:
- Course
- Semester
- Subject
- Date range
- Search text
- Publication/processing status (teacher/admin only)
- Sort by date/title/recently updated

Search results must be access-scoped. Empty, loading, error and no-results states required.

### 3.9 Recycle bin
- Lecture title, subject, deleted date, purge date.
- Restore action.
- Show “Permanent deletion after 30 days”.
- Admin sees institution-wide trash; teacher sees own deleted lectures.
- No student access.

### 3.10 Admin screens
- Course/semester/subject CRUD.
- User creation and deactivation.
- Teacher assignment and student enrollment.
- Job monitor with queue age, stage, attempts and safe failure code.
- Provider configuration with enabled/default state and credential-configured indicator.
- Provider test button.
- Audit log filters.
- System health for Postgres, Redis, worker and storage.
- Confirm destructive administrative actions.

## 4. Component inventory

- AppShell, Sidebar, Topbar, Breadcrumbs.
- RoleGate (presentation only; not a security boundary).
- DataTable, Pagination, FilterBar, SearchInput.
- StatusBadge, ProgressStages, EmptyState, ErrorState, Skeleton.
- AudioDropzone, UploadSummary.
- TranscriptSegmentRow, SpeakerBadge, SpeakerEditor.
- TranscriptEditor, NotesEditor, VersionHistory.
- PublishDialog, DeleteDialog, RestoreDialog.
- ShareLinkDialog, CopyLinkControl, RevokeLinkAction.
- NotificationBell, NotificationList.
- AdminMetricCard, JobTable, ProviderConfigForm, AuditTable.

Build reusable components where patterns repeat. Avoid premature component abstraction.

## 5. Interaction requirements

- Every async action has pending, success and failure feedback.
- Destructive actions require confirmation.
- Save actions prevent duplicate submissions.
- Form errors are shown beside fields and summarized accessibly.
- Optimistic updates are limited to low-risk UI state; never optimistically claim publication or file upload succeeded.
- Preserve form state after recoverable network errors.
- Disable actions the user is not permitted to perform.
- Status labels must be text, not color alone.
- Use `aria-live` for upload/processing state changes where appropriate.
- Keyboard focus returns sensibly after dialogs close.

## 6. Responsive behavior

- Desktop: full sidebar and two-pane review workspace.
- Tablet: collapsible sidebar; review panes stack or use tabs.
- Mobile: compact navigation, single-column lecture view, full-width editor controls.
- Tables become cards or horizontally scroll only where necessary.
- Transcript editor must remain usable on a narrow viewport.

## 7. Frontend data and state

- Use a query/cache library (e.g. TanStack Query) or a consistent custom data layer; do not mix arbitrary fetch patterns.
- Centralize API client, error mapping and session handling.
- Keep server state in query cache; keep ephemeral UI state local.
- Invalidate/refetch lecture data after edits, publish, restore and retry.
- Subscribe to SSE for processing status; reconnect with backoff and polling fallback.
- Use URL query parameters for shareable filters and pagination.
- Never put secret values, session tokens or raw share tokens in analytics/logging.
