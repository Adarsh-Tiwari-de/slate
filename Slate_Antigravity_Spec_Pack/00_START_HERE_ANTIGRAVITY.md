# SLATE — Antigravity Implementation Pack

**Document set:** Implementation specification  
**Product:** Slate  
**Prepared:** 13 November 2026  
**Audience:** Google Antigravity (coding agent), developers, technical reviewers  
**Status:** Build specification for the college prototype

## 1. How to use this pack

Treat this folder as the source of truth for implementation. Read these documents in order:

1. `01_PRODUCT_REQUIREMENTS.md` — product scope, roles, workflows, acceptance criteria.
2. `02_SYSTEM_ARCHITECTURE.md` — components, boundaries, runtime and deployment.
3. `03_DATA_MODEL.md` — relational model, constraints, indexes and lifecycle.
4. `04_API_CONTRACT.md` — REST endpoints, payloads, errors and authorization.
5. `05_AUDIO_AI_PIPELINE.md` — upload, preprocessing, transcription, diarization, notes.
6. `06_FRONTEND_UX_SPEC.md` — routes, screens, interaction and visual system.
7. `07_SECURITY_PRIVACY_OPERATIONS.md` — security controls, retention, audit, operations.
8. `08_TESTING_ACCEPTANCE.md` — test strategy, fixtures and definition of done.
9. `09_IMPLEMENTATION_PLAN.md` — milestones, sequencing and Antigravity execution rules.
10. `10_DECISIONS_AND_OPEN_ITEMS.md` — decisions, assumptions and unresolved configuration.

The documents are intentionally explicit. Where a requirement was previously agreed, it is marked **DECIDED**. Where a value or implementation detail was not established, it is marked **PROPOSED DEFAULT** or **OPEN CONFIGURATION**. Do not silently convert a proposal into a business requirement.

## 2. Product statement

Slate is a browser-based lecture transcription and AI-assisted notes platform for an educational institution. Teachers upload recorded lecture audio. Slate processes the recording asynchronously, generates a detailed near-verbatim transcript with speaker labels and timestamps, and produces structured study notes. A teacher reviews and edits both outputs before publishing them. Students can access only the published material available to their enrollment or a valid teacher-created share link.

The application has three roles: Student, Teacher and Admin. Admin also performs institution/IT administration. There is no separate IT role in this prototype.

## 3. Non-negotiable product rules

- The official product name is exactly **Slate**.
- Audio recordings are the input. This is an audio-only lecture workflow; do not add video ingestion as an MVP feature.
- Supported spoken-language scope: Hindi, English and Hinglish (code-switching between Hindi and English).
- The transcript must be detailed and near-verbatim, not merely a summary.
- Preserve relevant student questions and teacher answers. Do not filter student speech out just because teacher speech is prioritized.
- Teacher speech should be prioritized during speaker identification and review, but the transcript must represent the lecture meaningfully and faithfully.
- Background noise reduction is part of preprocessing. It must not distort speech or silently remove low-volume speech.
- Non-verbal sound labels are optional and must not block the MVP.
- Teacher review and explicit publication are mandatory. AI output must never become student-visible automatically.
- Shared links remain active until the teacher revokes them.
- Deleted lectures enter a recycle bin. Admin or the original teacher can restore them. Permanent deletion occurs after 30 days in the recycle bin.
- Admin creates teacher accounts and manually resets passwords.
- Course → Semester → Subject is the institution's academic hierarchy.
- Long-running transcription and note-generation work must run asynchronously in workers, not inside an HTTP request.
- Keep AI provider integrations behind interfaces. The product must not be coupled to one STT or LLM vendor.
- Do not expose private model reasoning or internal prompts to users. Show useful stage/status information only.

## 4. Antigravity operating instructions

Before writing code:

1. Inspect the repository and report its current state. Do not overwrite existing work blindly.
2. Create a concise implementation checklist mapped to the requirements in this pack.
3. Identify missing decisions in `10_DECISIONS_AND_OPEN_ITEMS.md`. Use the documented defaults for prototype development; isolate them in configuration so they can be changed.
4. Establish the monorepo, linting, formatting, type-checking, test runner and environment validation.
5. Implement a vertical slice before broad feature expansion: admin creates teacher/student → teacher signs in → teacher uploads audio → queued processing → transcript is persisted → teacher reviews and publishes → enrolled student reads it.
6. Keep the application runnable after each milestone.
7. Do not generate fake production behavior. If an AI provider is not configured, provide a clearly labelled development/mock provider that returns deterministic fixture output and cannot be mistaken for real transcription.
8. Do not leave critical buttons inert. If a feature is not implemented, hide/disable it with a clear reason and record it as unfinished.
9. Run tests, type-check, lint and build after each milestone. Fix failures before proceeding.
10. Maintain `IMPLEMENTATION_STATUS.md` with completed items, current work, blockers, tests run and known limitations.

## 5. Recommended repository layout

```text
slate/
  apps/
    web/                  # React + TypeScript + Tailwind
    api/                  # Node.js + Express REST API
    worker/               # BullMQ workers; can share API domain packages
  packages/
    contracts/            # Shared Zod schemas and API types
    config/               # Environment/config validation
    database/             # Prisma schema, migrations, seed
    domain/               # Domain types, policies, state machines
    providers/             # STT, diarization, LLM and storage adapters
    ui/                    # Optional shared UI primitives
  infra/
    docker/
    compose/
    scripts/
  docs/                    # This specification pack
  .env.example
  package.json
  pnpm-workspace.yaml
  README.md
  IMPLEMENTATION_STATUS.md
```

This is a recommendation, not a reason to introduce needless abstraction. Keep packages only where they create a clear boundary. A modular monolith is preferred over microservices for the prototype.

## 6. Baseline technology direction

- Frontend: React 19.x, TypeScript, Tailwind CSS 4.x, Vite.
- API: Node.js 26 LTS (verify dependency compatibility; Node 24 LTS is the fallback), Express 5.x, TypeScript.
- Validation/contracts: Zod schemas shared across API and frontend.
- Database: PostgreSQL 18.x where supported by the deployment environment.
- ORM/migrations: Prisma ORM 7 stable unless Prisma 8 has reached stable GA at implementation time and passes compatibility checks. Do not use a release candidate in production.
- Jobs: Redis + BullMQ.
- Authentication: server-side sessions with secure, HttpOnly cookies; do not store bearer tokens in localStorage.
- Audio storage: private local filesystem or S3-compatible object storage through a storage adapter. Keep file bytes out of PostgreSQL.
- AI: provider adapters for STT, diarization, audio preprocessing and LLM notes. Support local and cloud provider configuration as permitted by institution policy.
- Tests: Vitest, Supertest, Playwright; use PostgreSQL/Redis integration services in CI.
- Deployment: Docker Compose for prototype/local deployment; production may separate services while retaining the same contracts.

Exact patch versions must be selected and locked when implementation begins. Commit the lockfile.

## 7. Reference links checked for this specification

- React version status: https://react.dev/versions
- Node.js release status: https://nodejs.org/en/about/previous-releases
- PostgreSQL support policy: https://www.postgresql.org/support/versioning/
- Prisma ORM documentation: https://www.prisma.io/docs/orm
- BullMQ documentation: https://docs.bullmq.io/
- OpenAI speech-to-text guide (provider-specific reference, not a mandatory provider): https://developers.openai.com/api/docs/guides/speech-to-text
- OWASP File Upload Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html
- Express security best practices: https://expressjs.com/en/advanced/best-practice-security.html
- Tailwind CSS documentation: https://tailwindcss.com/docs

## 8. Final instruction to Antigravity

Build Slate as a coherent, secure, usable application—not a collection of disconnected demo screens. Preserve the decisions in this pack. When a requirement is ambiguous, choose the least surprising safe behavior, record the assumption, and keep it configurable. Never fabricate successful AI processing, publication, notifications or file operations.
