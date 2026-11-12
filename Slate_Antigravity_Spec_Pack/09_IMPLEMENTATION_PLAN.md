# 09 — Implementation Plan for Antigravity

## 1. Execution strategy

Build in vertical slices. Do not begin with every screen, then every API, then AI. Each milestone must leave a runnable, testable application.

Antigravity should work in small, verifiable batches. Before each batch, state the intended files and acceptance criteria. After each batch, run the relevant tests and report the result.

## 2. Milestones

### Milestone 0 — Repository reconnaissance and foundation
Deliver:
- repository inspection report;
- workspace structure;
- package manager and lockfile;
- TypeScript strict configuration;
- lint/format scripts;
- environment validation;
- Docker Compose for PostgreSQL and Redis;
- health endpoint;
- README quick start;
- `IMPLEMENTATION_STATUS.md`.

Exit criteria:
- clean install works;
- API and web start;
- database and Redis health checks pass;
- type-check/lint/build pass.

### Milestone 1 — Database and authentication
Deliver:
- Prisma schema and initial migration;
- seed script for initial Admin (credentials via environment, never hard-coded);
- login/logout/me;
- secure sessions;
- password hashing;
- forced password change;
- role middleware and policy module;
- audit event foundation.

Exit criteria:
- tests prove Student/Teacher/Admin role separation;
- no public registration;
- session cookie flags verified.

### Milestone 2 — Academic administration
Deliver:
- course/semester/subject management;
- user management;
- teacher assignments;
- student enrollment;
- admin UI screens.

Exit criteria:
- Admin can create a valid academic hierarchy and users;
- invalid relationships rejected;
- enrollment authorization tested.

### Milestone 3 — Lecture upload and private storage
Deliver:
- upload-session or streaming upload endpoint;
- file signature/type validation;
- size and 2-hour duration enforcement;
- private local storage adapter;
- checksum and asset metadata;
- lecture record and initial processing run;
- teacher upload UI.

Exit criteria:
- valid fixture uploads and persists;
- invalid/spoofed files rejected;
- no public filesystem access;
- API returns without running transcription.

### Milestone 4 — Queue and processing state
Deliver:
- Redis/BullMQ setup;
- transactional outbox or reconciliation strategy;
- worker process;
- state machine;
- progress events/SSE and polling fallback;
- retry/backoff;
- Admin job monitor.

Exit criteria:
- API enqueues job;
- worker updates stages;
- browser refresh does not cancel job;
- worker restart/retry tests pass.

### Milestone 5 — STT and diarization adapters
Deliver:
- provider interface and capability registry;
- at least one real configured STT provider;
- diarization adapter or documented local pipeline;
- canonical transcript normalizer;
- chunking and offset reconciliation;
- provider provenance;
- deterministic mock provider for tests only.

Exit criteria:
- consented Hindi, English and Hinglish fixtures run;
- transcript segments persist with timestamps;
- unsupported diarization degrades to unknown speakers without fabricated labels;
- provider failure/retry behavior works.

### Milestone 6 — Teacher transcript review
Deliver:
- transcript editor;
- speaker renaming;
- segment correction;
- version history;
- optimistic concurrency;
- save state and unsaved-change warning.

Exit criteria:
- edits create immutable versions;
- stale edit returns conflict;
- teacher can correct a fixture transcript.

### Milestone 7 — AI notes
Deliver:
- structured notes schema;
- notes provider adapter;
- transcript-grounded prompt;
- generation job;
- notes editor;
- transcript-version provenance;
- safe regeneration behavior.

Exit criteria:
- generated output validates;
- invalid JSON is handled;
- notes link to exact transcript version;
- teacher edits are never silently overwritten.

### Milestone 8 — Publication and student experience
Deliver:
- preview and publish/unpublish;
- student dashboard/library;
- lecture detail page;
- notes/transcript reading;
- scoped search;
- downloads;
- optional synchronized audio playback if selected.

Exit criteria:
- students see only published authorized lectures;
- unpublish immediately revokes student access;
- search does not leak private titles/transcripts.

### Milestone 9 — Share links, recycle bin and retention
Deliver:
- random share token generation and hashing;
- read-only public share view;
- revoke link;
- soft-delete;
- recycle-bin UI;
- restore policy;
- scheduled 30-day purge worker;
- purge retry and audit.

Exit criteria:
- link works until revoked;
- revoked link fails;
- only Admin/original teacher restores;
- 30-day purge is tested using controlled clock/time fixtures.

### Milestone 10 — Admin provider configuration and hardening
Deliver:
- provider settings UI;
- secret references;
- provider test;
- rate limits;
- security headers;
- CSRF protection;
- operational health;
- backups and restore documentation;
- full test suite.

Exit criteria:
- no secret leakage;
- security and role tests pass;
- local deployment can be recreated from README;
- full E2E suite passes.

## 3. Antigravity task protocol

For every task:
1. Read relevant spec sections.
2. Inspect existing implementation.
3. Write a short plan.
4. Implement only the scoped task.
5. Add/update tests.
6. Run targeted tests.
7. Run type-check and lint.
8. Inspect diff for secrets, dead code and accidental scope creep.
9. Update `IMPLEMENTATION_STATUS.md`.
10. Report completed work, tests and remaining risks.

Do not:
- replace the chosen stack without documenting a blocker and proposing a migration;
- introduce microservices, Kubernetes or complex event infrastructure for the prototype;
- put all logic in one giant controller;
- use `any` to bypass TypeScript;
- use in-memory arrays as persistent storage;
- return hard-coded fake success for upload/transcription/publication;
- expose local file paths or provider credentials;
- silently omit failed requirements;
- create buttons that do nothing;
- use destructive database resets outside disposable local test databases;
- run destructive shell commands without explaining their scope.

## 4. Definition of a complete prototype

A reviewer must be able to:
1. start the project from documented commands;
2. sign in as seeded Admin;
3. configure academic structure and users;
4. sign in as Teacher and upload audio;
5. observe asynchronous processing;
6. review/edit transcript and notes;
7. publish lecture;
8. sign in as Student and access the published content;
9. create and revoke a share link;
10. trash and restore a lecture;
11. inspect audit records and job failure handling.

At least one real STT provider must be integrated for a real transcription demonstration. A mock provider is acceptable for automated tests and UI development only, and must be visibly identified as mock mode.
