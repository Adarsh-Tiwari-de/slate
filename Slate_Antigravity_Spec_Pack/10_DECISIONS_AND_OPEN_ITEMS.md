# 10 — Decisions, Assumptions and Open Configuration

This document prevents the implementation agent from inventing product requirements. Values marked “proposed” are safe starting points, not historical user decisions.

## 1. Confirmed decisions (preserve)

| Topic | Decision |
|---|---|
| Product name | Exactly “Slate” |
| Product type | Browser-based web application |
| Audience | Students, Teachers and institution Admin |
| Admin role | Admin and IT responsibilities combined |
| Input | Audio-only lecture recordings |
| Spoken language scope | Hindi, English and Hinglish |
| Transcript style | Detailed, near-verbatim |
| Speakers | Speaker labels and timestamps required |
| Content preservation | Preserve relevant student questions and teacher answers |
| Teacher priority | Prioritize teacher speech/identification, without removing relevant student speech |
| Audio quality | Background-noise reduction is desired |
| Non-verbal sounds | Optional |
| Academic hierarchy | Course → Semester → Subject |
| Upload metadata | Title, subject, lecture date, semester; description optional |
| Editing | Teacher can edit transcript and AI notes |
| Publication | Teacher reviews and manually publishes |
| Student upload | Not allowed |
| Search/download | Required |
| Share links | Remain active until teacher revokes |
| Deletion | Recycle bin; restore by Admin or original teacher |
| Retention | Permanent deletion after 30 days in recycle bin |
| Admin accounts | Admin creates teacher accounts and manually resets passwords |
| Audit logs | Required |
| AI settings | Admin-configurable provider settings |
| Failure handling | Failed jobs visible and can be escalated to Admin |
| Async processing | Required for long transcription/note generation |
| Stack direction | React + TypeScript + Tailwind; Node + Express; PostgreSQL + Prisma; Redis/BullMQ-style workers |
| AI architecture | Modular provider adapters; support local/cloud options subject to institution policy |
| Deployment direction | Self-hostable/institution-managed |

## 2. Proposed defaults for prototype

These defaults allow Antigravity to build without blocking on every implementation choice. Keep them configurable.

| Topic | Proposed default |
|---|---|
| Runtime | Node.js 26 LTS after dependency compatibility verification; fallback Node 24 LTS |
| Frontend build | Vite |
| CSS | Tailwind CSS 4 |
| API style | REST `/api/v1` |
| API validation | Zod |
| Auth | Server-side session + HttpOnly cookie |
| Database | PostgreSQL 18 |
| ORM | Prisma 7 stable; upgrade only after Prisma 8 GA and compatibility verification |
| Queue | Redis + BullMQ |
| Upload formats | WAV, MP3, M4A/AAC, WebM/Opus if decoder supports |
| Max duration | 2 hours |
| Max upload bytes | Configurable; determine from deployment capacity |
| Storage | Private local filesystem in prototype; storage adapter for object storage |
| Job retry | 3 attempts with exponential backoff and jitter |
| Notes | Structured JSON + Markdown rendering |
| Student access | Active enrollment + published status |
| Share links | Random token, hash at rest, no expiry by default, explicit revocation |
| Recycle bin | 30 days |
| Search | PostgreSQL full-text search initially |
| Notifications | In-app notifications initially |
| Tests | Vitest, Supertest, Playwright |
| Deployment | Docker Compose |

## 3. Open items that must remain configurable

1. **Maximum upload bytes:** choose after deployment/storage sizing. Do not infer from the 2-hour duration.
2. **Exact audio formats/codecs:** validate actual decode support in target environment.
3. **STT provider/model:** select based on evaluation of Hindi, English and Hinglish, speaker labels and timestamps.
4. **Local vs cloud default:** Admin/institution policy. Never silently cloud-upload when local-only is selected.
5. **Diarization implementation:** provider may be integrated STT+diarization or separate pipeline.
6. **Teacher voice sample workflow:** whether teachers upload a short reference clip, how consent is captured, retention, deletion and model compatibility. Until decided, implement anonymous diarization and manual speaker renaming first.
7. **Audio playback:** whether students may stream the original audio or only read transcript/notes.
8. **Notes language:** default source language; confirm whether English-only notes should be selectable.
9. **Export formats:** minimum TXT for transcript and PDF for notes is practical; DOCX/PDF options can be configured.
10. **Notification channels:** in-app first; email requires institution mail configuration.
11. **Institution timezone and academic calendar:** store lecture date as local date and timestamps in UTC.
12. **Share-link optional expiry/password:** not required; do not add a mandatory expiry.
13. **Teacher collaboration:** whether multiple teachers can edit/own one lecture. Default: one original owner plus Admin.
14. **Student enrollment model:** course+semester enrollment is assumed; confirm whether enrollment is subject-specific.
15. **Institution legal/privacy notice:** institution must supply recording-consent and data-retention language.
16. **Backup retention and RPO/RTO:** deployment policy required.
17. **Exact production domain and TLS termination:** deployment-specific.
18. **UI brand assets:** logo, official colors and institution identity not yet specified.

## 4. How to resolve an open item

- Do not block unrelated implementation.
- Add configuration or an interface boundary.
- Use the proposed default.
- Record the assumption in `IMPLEMENTATION_STATUS.md`.
- Ask the project owner only when the decision changes security, data ownership, legal compliance, core user workflow or irreversible data behavior.

## 5. Current research caveats (13 November 2026)

- React docs list React 19.3 as the latest version.
- Node.js 26 entered LTS in October 2026; Node 24 is also LTS. Choose based on dependency compatibility, not novelty alone.
- PostgreSQL 18 is supported; select a currently supported minor release.
- Prisma documentation shows Prisma 7 as supported and Prisma 8 as a release candidate in some docs. Pin stable Prisma 7 unless Prisma 8 has reached stable GA when implementation starts.
- OpenAI's current speech-to-text documentation recommends `gpt-transcribe` for file transcription and states older models, including the specialized diarization model, are scheduled for shutdown on 26 February 2027. Keep diarization separate and provider-neutral.
- BullMQ supports retries/backoff, concurrency, deduplication, stalled-job recovery, events and metrics; use only the features needed for this prototype.
- OWASP upload guidance emphasizes allow-listed types, signature validation, generated filenames, size limits and authorization.

## 6. Sources

- React versions: https://react.dev/versions
- Node release schedule: https://nodejs.org/en/about/previous-releases
- Node 26 LTS release: https://nodejs.org/en/blog/release/v26.13.0
- PostgreSQL versioning: https://www.postgresql.org/support/versioning/
- Prisma ORM: https://www.prisma.io/docs/orm
- BullMQ: https://docs.bullmq.io/
- OpenAI speech-to-text: https://developers.openai.com/api/docs/guides/speech-to-text
- OWASP File Upload: https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html
- Express security: https://expressjs.com/en/advanced/best-practice-security.html
- Tailwind CSS: https://tailwindcss.com/docs
