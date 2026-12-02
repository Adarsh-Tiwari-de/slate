from doc_helpers import (
    add_chapter_heading,
    add_sec_heading,
    add_para,
    add_bullet,
    add_styled_table,
)


def build_chapter1(doc):
    add_chapter_heading(doc, "CHAPTER 1: INTRODUCTION", page_break=False)

    # 1.1
    add_sec_heading(doc, "1.1 Background and Academic Context", level=2)
    add_para(
        doc,
        "Classroom lectures remain the primary mode of instruction across undergraduate and postgraduate programmes in Indian colleges and universities. Despite the rapid proliferation of digital learning portals, live video conferencing, and recorded courseware, the synchronous classroom lecture continues to anchor curriculum delivery in Computer Applications, Engineering, and Science departments. In a typical 50-to-60-minute session, instructors introduce theoretical foundations, trace algorithmic derivations, work through step-by-step numerical or programming examples, and answer spontaneous student questions—frequently switching naturally between English technical terminology, Hindi explanations, and conversational Hinglish.",
    )
    add_para(
        doc,
        "During these sessions, students face a well-documented cognitive split [15]: they must simultaneously listen to conceptual explanations, parse visual derivations on the board, and transcribe handwritten or typed notes in real time. Empirical educational research by Mueller and Oppenheimer [15] demonstrates that verbatim transcription under time pressure degrades conceptual encoding, while selective note-taking under cognitive load frequently yields incomplete definitions, omitted intermediate steps in worked examples, and inconsistent study material across a cohort. Students who miss a lecture due to illness, academic competitions, or placement interviews are left without an authoritative written record of what was actually taught in class.",
    )
    add_para(
        doc,
        "When institutions or faculty members do record classroom or online lectures, those recordings are commonly shared as raw, unindexed audio or video files distributed across informal messaging groups or shared cloud drives. Because raw media files lack structural segmentation, timestamped transcripts, and searchable topic headings, revising a single five-minute derivation before semester examinations forces learners to scrub manually through an hour-long recording. Conversely, expecting faculty members to manually transcribe recordings and author polished study guides for every lecture imposes an unsustainable administrative burden.",
    )

    # 1.2
    add_sec_heading(doc, "1.2 Problem Statement and Commercial Limitations", level=2)
    add_para(
        doc,
        "Recent advances in Automatic Speech Recognition (ASR) and Large Language Models (LLMs) have made it technically feasible to automate the first draft of lecture transcription and summarization [1][2]. Weakly supervised multilingual acoustic-to-text models such as OpenAI Whisper [1] handle natural, code-switched English, Hindi, and Hinglish speech with segment-level timestamps, while transformer-based language models [2][13] can synthesize raw transcripts into structured study sections containing definitions, methods, and worked examples.",
    )
    add_para(
        doc,
        "However, deploying generic AI transcription tools directly into formal higher-education workflows introduces three critical institutional gaps:",
    )
    add_bullet(
        doc,
        "1. Absence of Mandatory Faculty Verification (Hallucination & Drift Risk): ",
        "Survey studies on natural language generation [12][21] and empirical audits of Whisper [18] demonstrate that both ASR models and LLMs can misrecognize domain-specific classroom terminology, omit negations, or introduce unsupported statements (hallucinations). Commercial meeting assistants such as Otter.ai [3] and Google Meet live captions [5] distribute automated transcripts and summaries immediately to participants without a mandatory faculty editorial gate, making unreviewed output unsuitable for university examination preparation.",
    )
    add_bullet(
        doc,
        "2. Lack of Institutional Academic Hierarchy and Enrollment Scoping: ",
        "General-purpose transcription and lecture-capture platforms such as Panopto [4] or Otter.ai [3] organize content into flat workspace folders or generic video libraries. They do not natively enforce a college’s relational academic structure—Course, Semester, Subject, and Lecture—tied to teacher subject assignments and student enrollment status.",
    )
    add_bullet(
        doc,
        "3. Vendor Lock-In and Data Governance Constraints: ",
        "Most commercial SaaS transcription platforms require institutions to upload classroom audio and student metadata exclusively to third-party vendor clouds under per-user subscription tiers. Colleges often require self-hostable infrastructure where recordings remain on institution-managed storage and where speech or language models can be swapped between local GPU inference and configured cloud APIs without rewriting the platform.",
    )

    # 1.3
    add_sec_heading(doc, "1.3 Proposed Solution: Slate’s Three Core Mechanisms", level=2)
    add_para(
        doc,
        "To close these gaps, we designed and implemented SLATE — A Browser-Based Lecture Transcription and AI-Assisted Notes Platform. Slate is a self-hostable, role-scoped academic web application built around three foundational architectural mechanisms:",
    )
    add_bullet(
        doc,
        "Mechanism 1 — Six-Level Institutional Hierarchy & RBAC: ",
        "Academic content is structured across Institute, Department, Course, Semester, Subject, and Lecture, enforced by a centralized Role-Based Access Control (RBAC) policy engine [14] (@slate/domain). Authenticated sessions use HTTP-only cookies, Argon2id password hashing, and CSRF token verification. Teachers can upload and edit lectures only within their assigned subjects, while students can access only published lectures for subjects in which they hold an ACTIVE enrollment.",
    )
    add_bullet(
        doc,
        "Mechanism 2 — Asynchronous Outbox & Queue Pipeline with Pluggable AI Adapters: ",
        "Uploading and transcribing hour-long classroom audio cannot block web request threads. Slate validates audio-only uploads via FFprobe, persists a transactional OutboxEvent alongside a ProcessingRun in PostgreSQL, and dispatches background jobs through Valkey (Redis-compatible) [10] and BullMQ [9]. Isolated worker processes (@slate/worker) execute FFmpeg audio preprocessing, Speech-to-Text (STT), speaker diarization, and structured LLM notes generation behind replaceable provider interfaces (@slate/providers).",
    )
    add_bullet(
        doc,
        "Mechanism 3 — Mandatory Two-Stage Teacher Editorial Gate: ",
        "AI output never reaches students automatically. In Stage 1, the assigned teacher reviews the machine-generated, timestamped transcript, corrects domain terminology, renames speaker labels, and saves a versioned transcript (guarded by serializable optimistic concurrency control). In Stage 2, the teacher triggers or edits AI-drafted structured notes while the lecture remains in DRAFT status. Only when the teacher explicitly invokes Publish does the material become visible in the Student Study Library.",
    )

    # 1.4
    add_sec_heading(doc, "1.4 Scope of Initial Deployment and System Boundaries", level=2)
    add_para(
        doc,
        "The initial release of Slate (verified across Milestones 0 through 10 in IMPLEMENTATION_STATUS.md) is scoped as a controlled, self-hostable institutional web application supporting the complete lecture lifecycle from audio ingestion to student study delivery:",
    )
    add_bullet(doc, "Audio-Only Ingestion: ", "Accepts WAV, MP3, M4A, AAC, WebM, and OGG/Opus recordings up to 500 MB (524,288,000 bytes) and 2 hours (7,200 seconds) per lecture. Video containers (e.g., MP4 with video streams) are automatically rejected by FFprobe inspection.")
    add_bullet(doc, "Multilingual Support: ", "Supports English (EN), Hindi (HI), Hinglish (HINGLISH), and automatic language detection (AUTO) across STT transcription and structured note generation.")
    add_bullet(doc, "Operational Governance: ", "Provides live Server-Sent Events (SSE) stage progress, in-app owner notifications, an administrative Processing Jobs console with safe retry controls, an append-only AuditEvent log, revocable SHA-256 public ShareLinks, and a 30-day soft-delete Recycle Bin with automated retention purge.")
    add_bullet(doc, "Explicitly Deferred Extensions: ", "Consistent with Section 2 of the approved synopsis, the current release does not include semantic vector search (RAG Q&A), external LMS/SSO connectors, offline Progressive Web App (PWA) caching, or aggregated student clickstream analytics; these are documented as Future Scope in Chapter 5.")

    # 1.5
    add_sec_heading(doc, "1.5 Hardware and Software Requirements", level=2)
    add_para(
        doc,
        "Because Slate is architected as a browser-based client-server platform with an asynchronous worker tier, hardware requirements are separated between the institutional host server (running the API, Worker, PostgreSQL, Valkey, and optional local GPU inference) and end-user client devices (Teachers, Students, and Administrators accessing Slate via a modern web browser).",
    )

    add_styled_table(
        doc,
        ["Component", "Minimum Requirement (Dev / Cloud AI)", "Recommended Requirement (Production / Local GPU)"],
        [
            ["Processor (CPU)", "4-core x86_64 CPU (2.4 GHz+)", "8-core / 16-thread x86_64 Server CPU (3.0 GHz+)"],
            ["System Memory (RAM)", "8 GB DDR4 RAM", "16 GB – 32 GB ECC DDR4/DDR5 RAM"],
            ["GPU (Optional Local STT)", "None (if using Cloud OpenAI/API adapter)", "NVIDIA GPU with >= 8 GB VRAM (CUDA) for local Whisper"],
            ["Storage", "20 GB SSD (OS, DB, & sample audio)", "250 GB+ NVMe SSD for PostgreSQL + STORAGE_ROOT audio"],
            ["Network Interface", "100 Mbps LAN / Broadband", "1 Gbps Institutional Ethernet with TLS Reverse Proxy"],
        ],
        col_widths=[1.6, 2.2, 2.5],
        caption="Table 1.1: Server and Host Hardware Requirements",
        font_size=9.5,
    )

    add_styled_table(
        doc,
        ["Client Component", "Minimum Specification", "Recommended Specification"],
        [
            ["Device Type", "Desktop, Laptop, or Tablet", "Desktop / Laptop with Audio Output"],
            ["Processor & RAM", "Dual-core CPU, 4 GB RAM", "Quad-core CPU, 8 GB RAM"],
            ["Web Browser", "Chrome 120+, Edge 120+, Firefox 121+", "Latest Google Chrome or Microsoft Edge"],
            ["Display Resolution", "1280 x 720 pixels", "1440 x 900 or 1920 x 1080 pixels"],
            ["Network", "5 Mbps broadband / Campus Wi-Fi", "25 Mbps+ Campus LAN / Wi-Fi for audio uploads"],
        ],
        col_widths=[1.6, 2.2, 2.5],
        caption="Table 1.2: Client Workstation Hardware Requirements",
        font_size=9.5,
    )

    add_styled_table(
        doc,
        ["Layer / Category", "Technology / Package", "Verified Version / Configuration"],
        [
            ["Operating System", "Windows 11 / Linux (Ubuntu 22.04+)", "Cross-platform Node.js & Docker Compose support"],
            ["Runtime & Package Mgr", "Node.js LTS & pnpm", "Node.js v24.20.0 LTS; pnpm 10.34.9 (Corepack)"],
            ["Language", "TypeScript (Strict Mode)", "TypeScript 5.9.3 (strict: true across 9 packages)"],
            ["Frontend Framework", "React, Vite, Tailwind CSS", "React 19, React Router, Vite bundler, Tailwind CSS"],
            ["Backend Framework", "Express.js (REST API + SSE)", "Express with Helmet, CORS, Cookie-Parser, Pino"],
            ["Database & ORM", "PostgreSQL & Prisma ORM", "PostgreSQL 18.6; Prisma 7.10.1 with SQL Migrations"],
            ["Queue & Cache Broker", "Valkey / Redis & BullMQ", "Valkey 9.0.7 (Redis protocol on 127.0.0.1:6379)"],
            ["Media Processing", "FFmpeg & FFprobe", "FFmpeg / FFprobe 9.0.2 (audio inspection & WAV chunking)"],
            ["Security & Auth", "Argon2id, HttpOnly Cookies, CSRF", "12-char min password, 480m idle / 24h absolute TTL"],
            ["Testing & QA", "Vitest & Playwright", "Vitest 5.1.0; Playwright 1.65.0 (Chromium E2E)"],
        ],
        col_widths=[1.6, 2.1, 2.6],
        caption="Table 1.3: Verified Software and Technology Stack",
        font_size=9.5,
    )

    # 1.6
    add_sec_heading(doc, "1.6 Deep Architectural Overview of the Technology Stack", level=2)
    add_para(
        doc,
        "Every technology in Slate was selected to satisfy institutional reliability, strict type safety across the full stack, and clean separation of concerns between synchronous web serving and asynchronous AI inference.",
    )

    add_sec_heading(doc, "1.6.1 Frontend Presentation: React, TypeScript, and Tailwind CSS", level=3)
    add_para(
        doc,
        "The browser client (@slate/web) is built with React 19 [6], TypeScript 5.9.3, and Tailwind CSS bundled via Vite. Using a shared @slate/contracts package, API request/response payloads and Zod validation schemas are shared directly between the Express backend and the React frontend, eliminating schema drift at compile time. Tailwind CSS design tokens (tokens.css) provide a clean, high-contrast academic workspace with role-aware navigation (AppShell.tsx and RoleGate.tsx) tailored for Administrators, Teachers, and Students.",
    )

    add_sec_heading(doc, "1.6.2 Backend API & Security: Node.js, Express, Cookie Sessions, and RBAC", level=3)
    add_para(
        doc,
        "The backend service (@slate/api) runs on Node.js 24 LTS [7] and Express. While early architectural planning considered stateless JWT bearer tokens, the final production implementation strengthens browser security by using server-side PostgreSQL Session records paired with HttpOnly, SameSite cookies, Argon2id password hashing, and explicit X-CSRF-Token validation on state-mutating requests. All passwords enforce a minimum length of 12 characters, and newly provisioned INVITED accounts are gated behind a mandatory first-login password change (/change-password). Every route enforces centralized RBAC policies from @slate/domain [14] and writes immutable AuditEvent records.",
    )

    add_sec_heading(doc, "1.6.3 Persistence: PostgreSQL 18 and Prisma 7 ORM", level=3)
    add_para(
        doc,
        "Structured institutional data—including users, sessions, the academic hierarchy, upload sessions, processing runs, transactional outbox events, versioned transcripts, structured notes, revocable share links, provider configurations, and notifications—is stored in PostgreSQL 18.6 [8] and accessed via Prisma 7.10.1 ORM. PostgreSQL provides ACID serializable transactions for optimistic concurrency control (preventing teachers from accidentally overwriting concurrent transcript or notes edits) as well as Generalized Inverted Index (GIN) full-text search indexes for fast, scoped keyword retrieval across published lectures.",
    )

    add_sec_heading(doc, "1.6.4 Asynchronous Queueing: Valkey/Redis and BullMQ", level=3)
    add_para(
        doc,
        "Speech-to-text transcription and LLM summarization can take tens of seconds to several minutes depending on lecture duration and hardware. To prevent HTTP timeouts and keep the web interface responsive, Slate uses Valkey 9.0.7 (a Redis-compatible in-memory store [10]) with BullMQ [9]. Crucially, Slate implements a transactional Outbox pattern: when an upload completes, the API atomically creates the Lecture, ProcessingRun, and OutboxEvent inside a single PostgreSQL transaction, and the worker’s OutboxReconciler ensures no job is ever lost even if the broker experiences a transient disconnect.",
    )

    add_sec_heading(doc, "1.6.5 Media & Pluggable AI Adapters: FFmpeg, STT, Diarization, and LLM", level=3)
    add_para(
        doc,
        "The @slate/providers package abstracts all external media and AI operations behind typed TypeScript interfaces. FFprobe 9.0.2 inspects uploaded streams to reject video files, and FFmpeg 9.0.2 normalizes audio into 16 kHz mono WAV chunks (e.g., 600-second chunks with 5-second overlap). STT adapters support OpenAI Whisper API, local whisper-cli inference [1], and deterministic mock adapters for offline testing; LLM adapters generate schema-validated StructuredNotesContent JSON with automatic repair retries if an LLM returns malformed JSON.",
    )

    add_sec_heading(doc, "1.6.6 Configuration Policies, Rate Limiting, and Security Defaults", level=3)
    add_para(
        doc,
        "Operational policies in Slate are governed by validated environment configuration in @slate/config rather than hard-coded magic constants. Table 1.4 documents the verified security, upload, and retention defaults enforced across the platform (as recorded in IMPLEMENTATION_STATUS.md and apps/api/src/app.ts).",
    )
    add_styled_table(
        doc,
        ["Configuration Parameter", "Verified Default", "Architectural Purpose"],
        [
            ["SESSION_IDLE_TTL_MINUTES", "480 (8 hours)", "Sliding inactivity timeout for authenticated browser sessions."],
            ["SESSION_ABSOLUTE_TTL_HOURS", "24 hours", "Maximum lifetime of a PostgreSQL Session before re-login."],
            ["PASSWORD_MIN_LENGTH", "12 characters", "Minimum password length enforced at provisioning and rotation."],
            ["MAX_AUDIO_UPLOAD_BYTES", "524,288,000 (500 MB)", "Maximum audio file size accepted by upload-init and streaming."],
            ["MAX_AUDIO_DURATION_SECONDS", "7,200 (2 hours)", "Maximum lecture duration verified via FFprobe inspection."],
            ["TRASH_RETENTION_DAYS", "30 days", "Retention window in Recycle Bin before worker auto-purge."],
            ["STUDENT_AUDIO_PLAYBACK_ENABLED", "false (configurable)", "Controls whether students can stream lecture audio via HTTP 206."],
            ["API JSON Body & Rate Limits", "256 KB; login/upload/export/shared", "Prevents payload abuse and brute-force/scraping bursts."],
        ],
        col_widths=[2.1, 1.45, 2.75],
        caption="Table 1.4: Verified Security, Upload, and Retention Policy Defaults",
        font_size=9.0,
    )

    add_sec_heading(doc, "1.7 Key Engineering Challenges and Architectural Solutions", level=2)
    add_para(
        doc,
        "Designing Slate for real Indian college classrooms required solving four recurring engineering challenges:",
    )
    add_bullet(
        doc,
        "1. Code-Switched Hinglish Classroom Speech: ",
        "Faculty frequently switch mid-sentence between English technical terms and Hindi explanations. Slate addresses this by propagating an explicit AudioLanguageHint (AUTO, EN, HI, HINGLISH) through the UploadSession and ProcessingRun to the STT adapter, while retaining full-text search support across Hindi, Hinglish, and English keywords.",
    )
    add_bullet(
        doc,
        "2. Preventing Orphaned Jobs During Long-Running AI Processing: ",
        "If an API server crashes between saving an upload and pushing a job to Redis, the lecture would remain stuck in QUEUED. Slate solves this using a transactional OutboxEvent written in the same ACID PostgreSQL transaction as the Lecture, paired with an OutboxReconciler in @slate/worker.",
    )
    add_bullet(
        doc,
        "3. Concurrent Faculty Edits Without Silent Data Loss: ",
        "If two browser tabs or co-teachers edit the same transcript or notes version simultaneously, naive updates overwrite earlier corrections. Slate enforces SERIALIZABLE PostgreSQL transactions and returns HTTP 409 VERSION_CONFLICT when the client’s expected base version is stale.",
    )
    add_bullet(
        doc,
        "4. Protecting Institutional AI Credentials: ",
        "Storing third-party API keys directly in a database risks credential exposure in backups or UI responses. Slate’s ProviderConfig model stores only an environment variable name (secretReference, e.g., OPENAI_API_KEY), which the worker resolves at runtime.",
    )

    add_sec_heading(doc, "1.8 Architectural Rationale and Design Trade-Offs", level=2)
    add_para(
        doc,
        "Several deliberate architectural trade-offs shaped Slate’s implementation. First, we chose a shared pnpm TypeScript monorepo over separate polyglot repositories so that Zod validation contracts (@slate/contracts) and RBAC policy functions (@slate/domain) compile against a single source of truth. Second, we chose server-side PostgreSQL sessions with HttpOnly cookies and explicit CSRF tokens over client-side localStorage JWTs, eliminating token-exfiltration risks from cross-site scripting (XSS) while enabling instant server-side session revocation on password reset or account disablement.",
    )
    add_para(
        doc,
        "Third, we paired PostgreSQL with a transactional outbox and Valkey/BullMQ rather than executing FFmpeg and STT synchronously inside Express request handlers or relying on fire-and-forget in-memory queues. This guarantees crash-resilient job delivery and allows horizontal scaling of @slate/worker processes across CPU or GPU nodes without altering the web tier.",
    )
