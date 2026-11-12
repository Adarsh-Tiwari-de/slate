# 02 — System Architecture and Technical Design

## 1. Architecture decision

Use a **modular monolith with a separately running worker process**. The browser application, REST API and worker are independently runnable deployment processes but share domain contracts and code. This is simpler to build and operate than microservices while keeping expensive AI workloads away from request handling.

## 2. Logical architecture

```text
                    Browser
                       |
                 HTTPS / same-site
                       |
             React + TypeScript + Vite
                       |
                REST API + SSE
                       |
             Node.js + Express 5
                       |
       ┌───────────────┼───────────────────┐
       |               |                   |
 Authentication   Domain Services      File Service
 Authorization    Lecture Service     Private Storage
       |               |                   |
       └───────────────┼───────────────────┘
                       |
             PostgreSQL + Prisma
                       |
                Transactional outbox
                       |
                 Redis / BullMQ
                       |
                Worker process
                       |
        ┌──────────────┼────────────────┐
        |              |                |
  Audio pipeline  STT/diarization   Notes LLM
        |              |                |
        └──────────────┼────────────────┘
                       |
               PostgreSQL + Storage
```

### 2.1 Frontend
- React SPA, TypeScript and Tailwind CSS.
- Communicates with API only; never connects directly to PostgreSQL, Redis, provider APIs or storage credentials.
- Uses shared Zod contracts where practical.
- Session cookie is sent using `credentials: "include"` for same-origin requests.
- Uses server-sent events (SSE) for job status updates or a polling fallback.
- Does not hold API keys or storage credentials.

### 2.2 API
Responsibilities:
- Authentication and session lifecycle.
- Role and resource authorization.
- Request validation.
- Academic hierarchy and enrollment.
- Lecture metadata and lifecycle.
- Secure upload initialization/completion.
- Transcript and notes CRUD/versioning.
- Publishing and share-link lifecycle.
- Search, exports and downloads.
- Admin settings and audit queries.
- Enqueueing jobs and exposing status.

The API must not:
- Run STT/LLM inference in a request handler.
- Trust client-supplied user IDs or roles.
- Serve arbitrary filesystem paths.
- expose internal provider credentials.
- Return private draft data to student routes.

### 2.3 Worker
Responsibilities:
- Claim and process queue jobs.
- Validate source audio and inspect media metadata.
- Normalize audio into provider-compatible working formats.
- Apply configured conservative denoising/VAD.
- Run transcription and diarization through adapters.
- Normalize provider output into Slate's canonical segment schema.
- Persist machine transcript and provenance.
- Generate notes from the transcript.
- Update processing state and progress.
- Retry transient failures with bounded backoff.
- Emit status events and notifications.
- Clean temporary files.

Workers must be restartable and idempotent. A worker should acquire a job/lecture processing lease or use a unique processing attempt ID. A duplicate job must not create duplicate transcript versions or duplicate notifications.

### 2.4 Storage
Use a storage adapter with operations such as:
- `putObject(key, stream, metadata)`
- `getObject(key)`
- `createReadStream(key, range?)`
- `deleteObject(key)`
- `headObject(key)`
- `getSignedReadUrl(key, ttl)` only when object storage is used and the URL is short-lived.

Local prototype storage:
- Store files outside the web root.
- Use generated opaque keys, not user filenames.
- Keep original upload, normalized audio, optional denoised audio, exports and temporary artifacts in separate prefixes/directories.
- Ensure permissions prevent untrusted users from reading files directly.

### 2.5 Database
PostgreSQL is the source of truth for:
- Users, roles, academic structure and enrollments.
- Lectures and processing/publication state.
- Transcript versions and segments.
- Notes versions.
- Share-link hashes and revocation state.
- Job attempts and provider metadata.
- Audit events and notifications.
- Provider configuration metadata (never plaintext secrets).

Redis is used for queue coordination and ephemeral events, not as the canonical source of lecture or transcript data.

## 3. Suggested technology baseline

| Area | Selection | Guidance |
|---|---|---|
| UI | React 19.x | Use current stable release; React docs list 19.3 as latest as of 13 Nov 2026. |
| Build | Vite | SPA build and local dev server |
| Language | TypeScript strict | `strict: true`, no implicit any |
| CSS | Tailwind CSS 4.x | Follow current v4 installation docs |
| API | Node.js 26 LTS + Express 5 | Verify all native modules and dependencies against Node 26; Node 24 LTS fallback |
| Validation | Zod | Validate all untrusted request and provider data |
| Database | PostgreSQL 18 | Use supported minor release |
| ORM | Prisma ORM 7 stable | Use Prisma 8 only if stable GA at implementation time |
| Queue | Redis + BullMQ | Retries, concurrency, events and recovery |
| Tests | Vitest + Supertest + Playwright | Unit, integration and browser E2E |
| Deployment | Docker Compose | API, web, worker, Postgres, Redis, optional local AI services |

Pin compatible versions. Do not use floating `latest` tags in production images.

## 4. Domain module boundaries

```text
auth/
  authentication, sessions, password reset, account status
users/
  user profile, roles, account administration
academics/
  courses, semesters, subjects, assignments, enrollments
lectures/
  metadata, ownership, processing state, publication, trash
uploads/
  upload validation, storage, checksums, file lifecycle
transcripts/
  versions, segments, editing, speaker mapping
notes/
  generation, versions, editing, publication snapshot
sharing/
  token generation, public-link authorization, revocation
search/
  scoped search and filters
jobs/
  enqueue, state, retries, worker events
providers/
  STT, diarization, denoising, LLM, storage adapters
admin/
  provider settings, operational views, retention
audit/
  append-only security and lifecycle events
notifications/
  in-app events and delivery preferences
```

Modules communicate through services/interfaces rather than importing each other's database internals. Avoid a generic repository abstraction for every table; use direct Prisma access behind domain services where it remains clear.

## 5. Provider interfaces

### Speech-to-text
```ts
interface TranscriptionProvider {
  id: string;
  capabilities: {
    languages: string[];
    wordTimestamps: boolean;
    segmentTimestamps: boolean;
    diarization: boolean;
    streamingFileResult: boolean;
    maxDurationSeconds?: number;
    maxFileBytes?: number;
  };
  transcribe(input: {
    audioPath: string;
    languageHints: string[];
    vocabularyHints?: string[];
    promptContext?: string;
    speakerReferences?: SpeakerReference[];
  }): Promise<ProviderTranscript>;
}
```

### Diarization
```ts
interface DiarizationProvider {
  id: string;
  diarize(input: {
    audioPath: string;
    expectedSpeakerCount?: number;
  }): Promise<SpeakerTurn[]>;
}
```

### Audio preprocessing
```ts
interface AudioPreprocessor {
  inspect(path: string): Promise<AudioMetadata>;
  normalize(path: string, outputPath: string): Promise<void>;
  denoise?(path: string, outputPath: string): Promise<void>;
  detectSpeech?(path: string): Promise<SpeechRegion[]>;
}
```

### Notes generation
```ts
interface NotesProvider {
  id: string;
  generate(input: {
    transcript: CanonicalTranscript;
    languagePolicy: "source_language" | "english" | "teacher_selected";
    notesTemplate: string;
  }): Promise<StructuredNotes>;
}
```

### Provider policy
- Provider capabilities must be queried/configured, not assumed.
- Do not force all capabilities into one provider. Transcription and diarization can be separate stages.
- Preserve provider name, model identifier, version if available, parameters and processing timestamps as provenance.
- Do not store raw provider response blindly; validate and normalize it.
- If a provider cannot diarize, return a transcript with an explicit `UNKNOWN` speaker state, not invented speaker attribution.
- Local/cloud choice is an Admin-controlled institution policy. Never silently send audio to a cloud provider if local-only mode is enabled.
- Credentials are injected at runtime from a secret store/environment; never included in prompts, logs or database plaintext.

## 6. Job architecture

Recommended queues:
- `lecture-processing` — main pipeline orchestration.
- `lecture-retention` — purge eligible trashed records.
- `notifications` — optional notification delivery.
- `exports` — PDF/DOCX generation if exports become expensive.

Job payloads should contain IDs and safe configuration references, not full audio bytes or secrets:
```json
{
  "lectureId": "uuid",
  "processingRunId": "uuid",
  "requestedByUserId": "uuid",
  "attempt": 1
}
```

Use deterministic job IDs such as `lecture:{lectureId}:run:{processingRunId}`. Use bounded retries (proposed default: 3 attempts) with exponential backoff and jitter for transient failures. Do not retry permanent validation errors.

A worker stage should:
1. Verify lecture is not deleted and processing run is current.
2. Acquire/renew processing lease.
3. Update status.
4. Execute stage.
5. Persist durable result.
6. Emit progress.
7. Release lease and mark success/failure.

A retry must either resume from a durable checkpoint or safely restart the current run. It must not append duplicate segments.

## 7. Status delivery

Preferred: SSE endpoint `GET /api/v1/lectures/:id/events`.
Events:
- `lecture.status`
- `lecture.progress`
- `lecture.completed`
- `lecture.failed`
- `heartbeat`

SSE must authenticate and authorize the caller. A teacher can subscribe to their own/assigned lectures; Admin can subscribe institution-wide; student subscriptions expose only published-safe state. Use polling as fallback:
`GET /api/v1/lectures/:id/processing`.

Do not broadcast provider stack traces or sensitive paths to the browser.

## 8. Observability

Structured logs should include:
- timestamp, level, service, requestId, traceId
- actor ID where appropriate (not password/session token)
- lecture ID and processingRun ID
- stage, provider ID, elapsed milliseconds
- safe error code and retry count

Metrics:
- uploads accepted/rejected
- queue depth and oldest-job age
- processing duration by stage/provider
- success/failure/retry rates
- worker heartbeat
- storage usage
- API latency and error rate
- number of lectures awaiting teacher review

Never log raw audio, transcript text by default, session cookies, authorization headers, password reset tokens or provider secrets.
