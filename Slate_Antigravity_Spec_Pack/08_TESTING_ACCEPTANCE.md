# 08 — Testing Strategy and Acceptance Checklist

## 1. Test pyramid

1. Unit tests: domain policies, state transitions, validators, token hashing, transcript normalization.
2. Integration tests: API + PostgreSQL + Redis + storage adapter + worker.
3. End-to-end tests: browser workflows by role.
4. AI evaluation tests: fixed consented audio fixtures and structured notes review.
5. Security tests: authorization boundaries, upload validation, session and share-link abuse.

Use real PostgreSQL and Redis in integration tests. SQLite is not an adequate substitute for PostgreSQL behavior, indexes, JSONB or concurrency semantics.

## 2. Critical unit tests

- Role policy matrix.
- Teacher ownership/assignment.
- Student enrollment and published visibility.
- Share token generation, hashing and revocation.
- Lecture processing state machine.
- Publication state transitions.
- Trash/restore/purge date calculation.
- Transcript segment timestamp validation.
- Transcript version conflict detection.
- Notes schema validation.
- Provider capability negotiation.
- Retry classification and backoff.
- File name sanitization and storage key generation.

## 3. API integration tests

### Authentication
- Valid login.
- Invalid login.
- Disabled account rejected.
- Session rotates after login.
- Logout invalidates session.
- Password change invalidates or rotates session as configured.
- CSRF protection works for state-changing cookie-authenticated requests.

### Authorization
- Student cannot upload.
- Student cannot view draft.
- Student cannot edit transcript or notes.
- Student cannot access another enrollment's lecture.
- Teacher cannot access another teacher's draft.
- Teacher cannot change provider settings.
- Teacher cannot restore another teacher's lecture unless Admin.
- Admin can perform allowed administrative actions.
- Share link cannot access a draft, trashed or revoked lecture.

### Upload
- Valid audio accepted.
- Unsupported file rejected.
- Spoofed MIME type rejected.
- Invalid signature rejected.
- Oversized file rejected.
- File over 2-hour duration rejected.
- Empty file rejected.
- Path traversal filename does not affect storage path.
- Duplicate upload/job behavior is deterministic.

### Processing
- API returns before processing completes.
- Job is queued after durable upload.
- Worker records stages.
- Worker crash/restart does not lose job.
- Transient provider failure retries within configured limit.
- Permanent validation failure does not retry.
- Duplicate delivery does not duplicate transcript segments.
- Failure is visible to teacher and Admin.
- Notes failure does not destroy transcript.

### Editing/publication
- Teacher edit creates a new transcript version.
- Concurrent stale edit returns 409.
- Notes version points to exact transcript version.
- Regeneration does not silently overwrite teacher edits.
- Publish blocked when required materials are missing.
- Student sees only published current versions.
- Unpublish removes student access immediately.

### Share/recycle
- Share link token is random and only hash stored.
- Link works before revocation.
- Link fails after revocation.
- Link remains valid until revoked (unless optional expiry explicitly configured).
- Teacher can restore own lecture within 30 days.
- Non-owner teacher cannot restore.
- Admin can restore.
- Retention worker purges after 30 days.
- Failed storage purge is retried and not falsely marked complete.

## 4. End-to-end scenarios

### E2E-01: Admin bootstrap
Admin signs in → creates course → semester → subject → teacher → student → assigns/enrolls → verifies structure.

### E2E-02: Teacher upload to publication
Teacher signs in → uploads a fixture audio recording → processing page shows stages → worker completes → teacher reviews transcript → edits one segment → saves → generates/reviews notes → publishes.

### E2E-03: Student reads lecture
Student signs in → sees published lecture → opens notes → opens transcript → downloads notes → confirms no draft/private fields are visible.

### E2E-04: Share link
Teacher creates link → unauthenticated browser opens read-only page → no other lecture is visible → teacher revokes link → same URL is denied.

### E2E-05: Trash and restore
Teacher trashes own lecture → lecture disappears from normal lists → teacher restores → content returns with versions intact.

### E2E-06: Failure recovery
Provider test fixture fails transiently → worker retries → final failure after retry limit → teacher sees actionable error → Admin sees safe diagnostics and can retry after fixing provider.

## 5. AI fixture/evaluation matrix

Keep consented, versioned fixtures with human-reviewed ground truth:
- English clean lecture.
- Hindi clean lecture.
- Hinglish/code-switching lecture.
- Teacher plus student question.
- Multiple speakers and interruption.
- Background noise.
- Technical terms and acronyms.
- Recording longer than provider chunk size.
- Quiet speech near end of sentence.

Evaluate:
- language/script preservation;
- WER/CER with documented normalization;
- teacher speech recall;
- student question/answer recall;
- diarization DER where ground truth exists;
- timestamp drift;
- note factuality;
- hallucinated or unsupported claims;
- teacher correction time.

Never use generated transcripts as ground truth. Do not state “99% accurate” without measured results and a disclosed evaluation set.

## 6. Accessibility checks

- Keyboard-only sign-in, navigation, dialogs and editors.
- Visible focus.
- Labels and field errors announced.
- Color contrast.
- Screen-reader status announcements for upload and processing.
- Semantic headings and landmarks.
- Reduced motion respected.
- Responsive zoom and narrow viewport behavior.

## 7. Performance and resilience checks

- Paginated lecture list with realistic data volume.
- Transcript with thousands of segments.
- Concurrent uploads within configured limits.
- Worker concurrency does not exhaust memory.
- Redis outage behavior.
- PostgreSQL outage behavior.
- Storage outage behavior.
- Browser refresh during processing.
- SSE disconnect/reconnect and polling fallback.
- Worker termination during each stage.

## 8. Definition of done

A feature is done only when:
- acceptance criteria pass;
- validation and authorization are implemented server-side;
- loading, empty, success and failure UI states exist;
- audit event added where required;
- tests are written and passing;
- migrations are committed;
- no secrets are committed;
- docs are updated;
- lint, type-check and build pass;
- implementation status is updated.
