# 07 — Security, Privacy and Operations

## 1. Security posture

Slate contains lecture recordings, transcripts and potentially identifiable voices. Treat all uploaded audio and derived text as private institutional data.

Security requirements apply to the prototype, not only production.

## 2. Authentication and sessions

- Password hashing: Argon2id preferred; use a vetted implementation and institution-approved parameters.
- Never store plaintext passwords.
- Server-side sessions with cryptographically random session IDs.
- Session cookie: `HttpOnly`, `Secure` in HTTPS environments, `SameSite=Lax` or stricter where compatible, narrow path/domain.
- Rotate session ID after login and privilege changes.
- Expire idle and absolute sessions using configurable policy.
- Logout invalidates server-side session.
- Protect cookie-authenticated state-changing requests against CSRF (SameSite plus CSRF token/origin validation as appropriate).
- Rate-limit login, password reset and share-token endpoints.
- Use generic login failure messages.
- Admin creates accounts; no public registration.
- Admin reset forces a password change and invalidates prior sessions where appropriate.
- Do not store tokens in localStorage.

## 3. Authorization

- Deny by default.
- Centralize policy functions.
- Check role and resource relationship on every protected request.
- Verify lecture ownership/assignment, enrollment and publication status server-side.
- Share links grant read-only access to one published lecture only.
- Never rely on frontend route guards.
- Conceal resource existence with 404 where appropriate to prevent ID enumeration.
- Admin actions must be audited.
- Test horizontal privilege escalation (teacher A accessing teacher B's draft; student A accessing student B's enrollment).

## 4. Upload and file security

Follow OWASP upload guidance:
- allow-list audio extensions and actual media types;
- inspect file signatures/container, not just request header;
- generate server-side filenames/storage keys;
- enforce byte-size and duration limits;
- require authenticated authorized teacher;
- store outside web root/private bucket;
- never execute uploaded content;
- decode media in isolated worker process/container;
- set CPU, memory and wall-clock limits for decoders;
- protect against path traversal, symlink abuse, archive/container parser vulnerabilities and decompression/resource exhaustion;
- compute checksum;
- optionally malware-scan files in production;
- restrict download and streaming endpoints by authorization.

The API must not accept a storage path from the client.

## 5. Audio worker isolation

The worker processes untrusted media and should run with:
- non-root user;
- read-only base filesystem where possible;
- dedicated temporary writable directory;
- CPU/memory/process/time limits;
- no privileged mode;
- no Docker socket mount;
- no broad host filesystem mounts;
- network disabled by default for local-only provider mode;
- only explicitly allowed network destinations if cloud AI is institution-enabled;
- no access to API secrets except the specific provider credential required for that job;
- cleanup of temporary files after success/failure.

If a separate sandbox container is used for media tools, do not expose host devices or arbitrary mounts.

## 6. Provider secrets and configuration

- Secrets are injected via environment variables or a secret manager.
- Database stores only secret references and non-secret configuration.
- Encrypt secrets at rest if a secret store persists them.
- Mask credentials in admin UI.
- Never include credentials in job payload, prompt, transcript, logs, audit metadata or error responses.
- Admin cannot retrieve the original secret after save.
- Provider test uses a minimal request and returns sanitized status.
- Local-only mode must block outbound requests at infrastructure level, not merely by UI preference.
- Record which provider/model processed each lecture.

## 7. Web/API hardening

- TLS in deployed environments.
- Helmet/security headers.
- Strict CORS allow-list; prefer same-origin.
- Request body size limits.
- Zod validation for all inputs.
- Parameterized database access through Prisma.
- Rate limiting on authentication, upload initialization, exports and share endpoints.
- Avoid open redirects.
- Safe `Content-Disposition` and content types.
- Do not render transcript text as raw HTML. Escape output; sanitize any permitted rich text.
- Use CSP compatible with app requirements.
- Avoid verbose production errors.
- Keep dependencies patched; run audit/SCA tooling.
- Set trusted proxy configuration explicitly; do not blindly trust arbitrary forwarded headers.

## 8. Privacy and retention

- Collect only data needed for academic operation.
- Tell users recordings are processed to produce transcripts and notes.
- Define institutional consent/notice for recording and voice references.
- Voice reference samples are optional and require explicit consent.
- Provide deletion of voice references and associated embeddings.
- Retain lecture assets and derived content while lecture is active.
- Trash retention: 30 days (DECIDED).
- After 30 days, purge original audio, derived audio, transcript versions, notes versions and exports unless a legal/institutional hold applies.
- Keep minimal audit evidence where policy requires it; do not retain transcript/audio content in audit logs.
- Define backup retention separately; logical deletion does not immediately erase backup copies.
- Do not use institutional audio to train third-party models unless there is explicit institutional authorization and a separate policy.

## 9. Audit events

At minimum record:
- login success/failure (avoid excessive sensitive detail)
- logout
- account create/update/deactivate
- password reset initiated/completed
- academic structure create/update/deactivate
- enrollment and assignment changes
- lecture upload accepted/rejected
- processing started/completed/failed/retried
- transcript version created/edited
- notes generated/edited
- publish/unpublish
- share link created/revoked/accessed (access aggregation may be sufficient)
- lecture trashed/restored/purged
- provider configuration changed/tested
- admin access to sensitive operational views where policy requires

Audit records are append-only to normal application roles. Admin can read/filter, not alter.

## 10. Failure handling and escalation

Classify failures:
- `VALIDATION_FAILED` — permanent; user must correct input.
- `UNSUPPORTED_MEDIA` — permanent.
- `PROVIDER_RATE_LIMIT` — transient; retry with backoff.
- `PROVIDER_UNAVAILABLE` — transient.
- `PROVIDER_AUTH_FAILED` — configuration issue; alert Admin, do not retry indefinitely.
- `TRANSCRIPTION_FAILED` — bounded retry, then Admin escalation.
- `DIARIZATION_FAILED` — pipeline may continue without diarization only if policy allows; mark speakers unknown.
- `NOTES_GENERATION_FAILED` — transcript remains available for teacher review; notes can be retried.
- `STORAGE_FAILED` — retry safely; do not mark success.
- `INTERNAL_ERROR` — bounded retry and correlation ID.

Teacher sees a useful message and support reference. Admin sees safe diagnostic metadata and retry controls.

## 11. Backups and recovery

- Scheduled PostgreSQL backups.
- Backup private object storage or ensure underlying storage snapshots are reliable.
- Test restore procedure, not just backup creation.
- Redis is queue infrastructure; database/outbox must allow jobs to be reconciled if Redis data is lost.
- Workers must resume/retry after restart.
- Document RPO/RTO targets as deployment-specific configuration; do not invent institution commitments.
- Verify restore consistency between database asset records and storage objects.

## 12. Operational health

Health checks:
- API liveness and readiness.
- PostgreSQL connectivity.
- Redis connectivity.
- Worker heartbeat and queue age.
- Storage read/write test.
- Provider availability test (Admin-triggered, not on every health check).
- Disk capacity and temporary storage usage.

Do not expose detailed infrastructure health publicly. Public health endpoint should reveal only basic service readiness.
