# Slate

Institutional academic lecture management platform built to process **audio-only** lecture uploads in **Hindi, English, and Hinglish** into near-verbatim timestamped, speaker-labeled transcripts (preserving student Q&A) and grounded structured study notes, gated behind explicit teacher review and publication.

## Implemented Scope (Milestones 0–10)

- **Foundation & RBAC (`ADMIN`, `TEACHER`, `STUDENT`)**: PostgreSQL + Prisma 7 schema (`Course` → `Semester` → `Subject`, scoped `TeacherSubjectAssignment` and `StudentEnrollment`), Argon2id passwords, Redis/Valkey-backed HTTP-only sessions with CSRF verification, forced initial password change, account lockout, and redacted audit logging.
- **Audio-Only Ingestion & Streaming (`apps/api`, `packages/storage`)**: Private disk-backed audio storage with path-traversal guards, FFprobe codec verification rejecting video streams, 2-hour / 500 MB cap, and range-enabled authenticated audio playback (`GET /api/v1/lectures/:id/audio`).
- **Asynchronous Pipeline & Workers (`apps/worker`, `packages/providers`)**: Transactional outbox + BullMQ/Valkey job execution with stage lease recovery, Redis Pub/Sub SSE progress updates (`GET /api/v1/lectures/:id/processing/events`), FFmpeg normalization & chunking, Hindi/English/Hinglish STT (`mock`, `whisper_cli`, `openai`), optional diarization (`none`, `mock`, `pyannote_http`), grounded LLM notes generation (`mock`, `ollama`, `openai`) plus teacher review/overwrite guard and JSON/Markdown/HTML print export.
- **Revocable Share Links, Recycle Bin & Retention Purge**: Unguessable token creation (`sha256` hashed at rest; raw URL returned once at creation), zero-expiry until explicit revocation (`GET /api/v1/shared/:token`), 30-day soft-delete Recycle Bin restoration for Admin or original lecture teacher, and daily retention purge deleting database versions plus private audio files.
- **Provider Registry, In-App Notifications & Operational Hardening**: Admin `/admin/providers` CRUD + connectivity/binary checks using environment variable references only (`secretReference`, never raw API keys in DB), teacher `PROCESSING_READY` / `PROCESSING_FAILED` notifications + Header Bell UI, Security Headers / CORS / Rate Limiters (`auth`, `upload-init`, `exports`, `shared`), and Playwright E2E suite (`E2E-01`..`E2E-06`).

## Prerequisites

- **Node.js**: 22 LTS
- **pnpm**: 10 (`corepack enable`)
- **PostgreSQL**: 16–18 (pg_trgm extension / local dev service)
- **Redis / Valkey**: 7+ / 9+
- **FFmpeg & FFprobe**: required on `PATH` or configured via `FFMPEG_PATH` / `FFPROBE_PATH` in `.env`

## Quick Start (Local Development)

1. Configure environment variables:

```bash
cp .env.example .env
# Edit DATABASE_URL, REDIS_URL, SESSION_SECRET (min 32 chars), FFMPEG_PATH, FFPROBE_PATH
```

2. Install dependencies, migrate PostgreSQL, generate Prisma Client, and seed baseline Admin + Provider entries:

```bash
corepack pnpm install
corepack pnpm --filter @slate/database db:migrate
corepack pnpm --filter @slate/database db:generate
corepack pnpm --filter @slate/database db:seed
```

3. Build shared workspace packages and start API, Worker, and Web UI in separate terminals:

```bash
corepack pnpm --filter "./packages/*" build
corepack pnpm dev:api
corepack pnpm dev:worker
corepack pnpm dev:web
```

- Web UI: `http://localhost:5173`
- API Health: `http://127.0.0.1:4000/health` (and `/ready`)

## AI Provider Configuration & Secret Management

Slate **never persists raw API keys or credentials** in PostgreSQL (`provider_configs` stores non-secret parameters plus `secret_reference` env var identifiers such as `OPENAI_API_KEY`).

1. Set the actual secret in the API/Worker host environment (`.env` locally or your secret manager in deployment):
   - `OPENAI_API_KEY` (for `STT_PROVIDER=openai` / `NOTES_PROVIDER=openai`)
   - `DIARIZATION_SERVICE_URL` (optional external HTTP diarizer)
   - `FFMPEG_PATH` / `FFPROBE_PATH` / `WHISPER_CLI_PATH`
   - `OLLAMA_BASE_URL` (local/private LLM runtime)
2. Sign in as Admin and open **Providers** (`/admin/providers`) to register/toggle providers, set defaults, enter only the `secretReference` env var name, and click **Test connectivity** (runs safe health/executable checks with credentials redacted from output and logs).

## Security, Rate Limiting & Privacy Controls

- **Headers & CORS**: Strict `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Content-Security-Policy`, and single-origin CORS (`APP_ORIGIN`) with `trust proxy` configurable for reverse proxies.
- **Rate Limits**:
  - `POST /api/v1/auth/login` (`LOGIN_RATE_LIMIT_MAX`, `LOGIN_RATE_LIMIT_WINDOW_MS`)
  - `POST /api/v1/lectures/uploads` (`20` requests / 15 min)
  - `GET /api/v1/lectures/:id/exports/*` (`60` requests / 15 min)
  - `GET /api/v1/shared/:token` (`60` requests / min)
- **Redaction**: Authorization headers, cookies, passwords, session IDs, connection strings (`postgresql://`, `redis://`), Bearer/API tokens, and share tokens are sanitized from logs, audit events, and notification bodies.

## Verification Commands

```bash
corepack pnpm format:check
corepack pnpm type-check
corepack pnpm lint
corepack pnpm test:unit
corepack pnpm test:integration
corepack pnpm test:e2e
corepack pnpm build
```

> Integration tests and `test:e2e` require reachable PostgreSQL (`127.0.0.1:5432`), Redis/Valkey (`127.0.0.1:6379`), and `ffmpeg`/`ffprobe` binaries configured in `.env`.

## Backup, Restore & Storage Consistency Runbook

Slate state resides in two stores that **must be backed up together**:

1. **PostgreSQL database** (`DATABASE_URL`) — metadata, users, academics, versioned transcripts/notes, outbox/jobs, share link hashes, audit events, and asset storage keys.
2. **Private Local Audio Storage (`STORAGE_ROOT`)** — original uploads and derived preprocessed chunks (served exclusively via authenticated API routes, never public web roots).

### Backup Procedure

```bash
# 1. Dump PostgreSQL consistently using custom format
pg_dump --format=custom --no-owner --file="slate_db_$(date +%F_%H%M).dump" "$DATABASE_URL"

# 2. Archive private local storage root
tar -czf "slate_storage_$(date +%F_%H%M).tar.gz" -C "$STORAGE_ROOT" .
```

### Restore & Consistency Drill

```bash
# 1. Stop API and Worker before restoring so no new uploads mutate files mid-restore
# 2. Restore PostgreSQL dump
pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL" slate_db_YYYY-MM-DD_HHMM.dump

# 3. Extract private local storage into STORAGE_ROOT
mkdir -p "$STORAGE_ROOT"
tar -xzf slate_storage_YYYY-MM-DD_HHMM.tar.gz -C "$STORAGE_ROOT"

# 4. Run pending Prisma migrations (if any)
corepack pnpm --filter @slate/database db:migrate

# 5. Verify every active LectureAsset.storageKey exists on disk under STORAGE_ROOT
node -e '
import("./packages/database/dist/index.js").then(async ({ createDatabaseConnection }) => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const root = path.resolve(process.env.STORAGE_ROOT || "./storage");
  const db = createDatabaseConnection(process.env.DATABASE_URL);
  const assets = await db.prisma.lectureAsset.findMany({
    where: { lecture: { deletedAt: null } },
    select: { lectureId: true, storageKey: true },
  });
  let missing = 0;
  for (const a of assets) {
    if (!fs.existsSync(path.join(root, a.storageKey))) {
      console.error("MISSING ASSET:", a.lectureId, a.storageKey);
      missing++;
    }
  }
  console.log("Checked assets:", assets.length, "Missing:", missing);
  await db.disconnect();
  process.exit(missing > 0 ? 1 : 0);
});
'
```
