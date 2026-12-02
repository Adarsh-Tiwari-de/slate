from doc_helpers import (
    add_chapter_heading,
    add_sec_heading,
    add_para,
    add_bullet,
    add_styled_table,
)


def build_chapter2(doc):
    add_chapter_heading(doc, "CHAPTER 2: OBJECTIVES & LITERATURE REVIEW", page_break=True)

    # 2.1
    add_sec_heading(doc, "2.1 Primary Project Objectives", level=2)
    add_para(
        doc,
        "Grounded in the classroom documentation bottlenecks and institutional trust requirements identified in Chapter 1, the Slate project pursues two primary engineering and pedagogical objectives:",
    )
    add_bullet(
        doc,
        "Objective 1 — Role-Scoped Academic Platform & Asynchronous Multilingual AI Pipeline: ",
        "Develop a browser-based academic platform with centralized role-based access control (RBAC) [14] that organizes lectures across a six-level institutional hierarchy (Institute, Department, Course, Semester, Subject, and Lecture) and uses an asynchronous AI pipeline (Valkey/Redis + BullMQ) with replaceable local NVIDIA GPU or cloud adapters to transcribe classroom audio [1] in English, Hindi, and Hinglish and generate topic-based draft lecture notes [2].",
    )
    add_bullet(
        doc,
        "Objective 2 — Mandatory Two-Stage Teacher Editorial Gate & Operational Governance: ",
        "Enforce a mandatory two-stage teacher review and publication workflow in which assigned faculty verify timestamped transcripts and manually publish AI-drafted notes before enrolled students can read, search, export (TXT, Markdown, DOCX, PDF), and share them [12], supported by administrative tools for job logging, safe retries, provider configuration without secret leakage, and a 30-day Recycle Bin.",
    )

    # 2.2
    add_sec_heading(doc, "2.2 Literature Review and Thematic Analysis", level=2)
    add_para(
        doc,
        "The academic and technical studies reviewed for Slate fall into three interconnected research themes: (1) Automatic Speech Recognition (ASR) and multilingual/code-switched classroom audio processing; (2) sequence modelling, transformer architectures, and grounded structured text generation; and (3) hallucination, semantic drift, and reliability safeguards in AI-generated educational material. Pedagogical research on student note-taking [15][20][22] provides the overarching classroom context.",
    )

    add_sec_heading(doc, "2.2.1 Theme 1: Evolution of Speech Recognition & Multilingual Classroom Audio", level=3)
    add_para(
        doc,
        "For several decades, speech recognition systems relied on Hidden Markov Models (HMMs) paired with Gaussian Mixture Models (GMMs). Around 2012, Hinton et al. [11] demonstrated that Deep Neural Networks (DNNs) substantially outperformed GMMs for acoustic modelling, triggering a paradigm shift in ASR accuracy. A decade later, Radford et al. [1] introduced OpenAI Whisper, demonstrating that large-scale weakly supervised training across 680,000 hours of multilingual audio enables robust zero-shot transcription across diverse accents, background noise, and code-switched speech.",
    )
    add_para(
        doc,
        "Subsequent extensions directly inform Slate’s design. Bain et al. [16] proposed WhisperX, combining voice-activity-based chunking, batched inference, and forced phoneme alignment to produce accurate word-level timestamps on long-form audio. For Indian higher-education classrooms—where faculty routinely alternate between English technical vocabulary and Hindi/Hinglish explanations—Bhogale et al. [17] introduced the Vistaar benchmark for Indian-language ASR, while Pratap et al. [19] scaled Massively Multilingual Speech (MMS) models across more than 1,000 languages. More recently, Paik et al. [23] introduced HiKE to evaluate hierarchical code-switching accuracy, highlighting that mixed-language classroom audio requires explicit evaluation and adapter flexibility rather than a single monolithic monolingual model.",
    )

    add_sec_heading(doc, "2.2.2 Theme 2: Transformer Sequence Modelling and Grounded Note Generation", level=3)
    add_para(
        doc,
        "The transformer architecture introduced by Vaswani et al. [2] replaced recurrent sequence processing with self-attention, enabling large language models (LLMs) to capture long-range dependencies across entire lecture transcripts. Lewis et al. [13] further showed with Retrieval-Augmented Generation (RAG) that conditioning language generation on explicit, retrieved source documents significantly improves factual grounding. In Slate, this principle is applied directly: the LLM notes generator is conditioned strictly on the teacher-verified lecture transcript and constrained to output a structured JSON schema containing grounded sections (overview, key points, definitions, methods, examples, and Q&A recap).",
    )

    add_sec_heading(doc, "2.2.3 Theme 3: Hallucination, Semantic Drift, and Human-in-the-Loop Necessity", level=3)
    add_para(
        doc,
        "Despite rapid progress, automated ASR and LLM pipelines are inherently probabilistic and remain vulnerable to errors unsuitable for unverified academic distribution. Ji et al. [12] and Huang et al. [21] provide comprehensive taxonomies of intrinsic hallucinations (contradicting the source transcript) and extrinsic hallucinations (fabricating unsupported claims). Koenecke et al. [18] found that roughly 1% of Whisper transcriptions contained fully hallucinated phrases, with 38% of those hallucinations including explicit harms. Furthermore, Zheng et al. [24] and Lee et al. [25] demonstrated in 2026 studies that even LLM-based post-ASR correction exhibits semantic drift and polarity errors in technical lectures when deployed without human sign-off. Consequently, Slate treats the teacher not as an optional reviewer, but as a mandatory architectural gatekeeper.",
    )

    # Summary Table 2.1 (all 12 studies from Table 1 of Adarshhh_synopsis.pdf)
    add_styled_table(
        doc,
        ["Author & Year", "Title of the Paper", "Key Contribution", "Research Gap", "Slate Design Improvement"],
        [
            [
                "Bain et al. (2023) [16]",
                "WhisperX: Time-Accurate Speech Transcription of Long-Form Audio",
                "Adds VAD chunking, batched inference, and forced alignment to Whisper for word-level timestamps.",
                "Focuses on timestamp accuracy; offers no editing, review, or academic structure.",
                "Uses chunked timestamps in the transcript editor so teachers can locate and correct errors.",
            ],
            [
                "Bhogale et al. (2023) [17]",
                "Vistaar: Diverse Benchmarks and Training Sets for Indian Language ASR",
                "Provides Indian-language ASR benchmarks and improved Whisper-based models.",
                "Supplies models and benchmarks only; no end-to-end classroom workflow.",
                "Supports Indian-language evaluation and configurable STT providers for Hindi/Hinglish.",
            ],
            [
                "Ji et al. (2023) [12]",
                "Survey of Hallucination in Natural Language Generation",
                "Categorizes intrinsic and extrinsic hallucinations and reviews mitigation methods.",
                "Automated checks alone cannot guarantee pedagogical accuracy for exams.",
                "Keeps all AI-generated notes in DRAFT state until the assigned teacher edits and publishes.",
            ],
            [
                "Koenecke et al. (2024) [18]",
                "Careless Whisper: Speech-to-Text Hallucination Harms",
                "Finds ~1% of Whisper transcripts contain fully hallucinated phrases (38% with harms).",
                "Diagnoses the problem without proposing workflow-level institutional safeguards.",
                "Requires teacher verification of the transcript before note generation and publication.",
            ],
            [
                "Pratap et al. (2024) [19]",
                "Scaling Speech Technology to 1,000+ Languages",
                "Presents Massively Multilingual Speech (MMS) models across 1,000+ languages.",
                "Evaluated on benchmark speech, not spontaneous code-switched lectures.",
                "Allows multilingual and Indian-language models to be plugged in via STT adapters.",
            ],
            [
                "Case et al. (2024) [20]",
                "Students’ Experiences of the Value of Lectures for Their Learning",
                "Examines across four institutions how students value lectures for learning.",
                "Studies live lectures only, not recordings, transcripts, or AI study material.",
                "Preserves the lecture as primary source and derives notes only from verified transcripts.",
            ],
            [
                "Huang et al. (2025) [21]",
                "A Survey on Hallucination in Large Language Models",
                "Proposes taxonomy of factuality/faithfulness hallucinations and detection methods.",
                "Mitigation remains imperfect and disconnected from teacher publishing workflows.",
                "Generates notes from teacher-verified transcripts and enforces a manual publish gate.",
            ],
            [
                "Crawford & Parsell (2025) [22]",
                "Lectures in Higher Education: A 22-Year Systematic Review",
                "Reviews 22 years of higher-ed lecture research, including recorded lectures.",
                "Literature review only; proposes no tool for converting recordings to verified notes.",
                "Provides indexed, FTS-searchable transcripts and structured notes for easy revision.",
            ],
            [
                "Paik et al. (2025) [23]",
                "HiKE: Hierarchical Evaluation for Code-Switching ASR",
                "Introduces word/phrase/sentence code-switching benchmark (Korean-English).",
                "Targets Korean-English; Hindi-English (Hinglish) lectures are not covered.",
                "Supports explicit EN/HI/HINGLISH/AUTO language hints per lecture upload.",
            ],
            [
                "Zheng et al. (2026) [24]",
                "Towards Robust Dysarthric Speech Recognition: LLM-Agent Post-ASR",
                "Uses LLM Judge-Editor over top-k ASR hypotheses to evaluate semantic fidelity.",
                "Evaluated on dysarthric speech; automatic correction with no human sign-off.",
                "Retains versioned transcript history with the teacher as the final semantic reviewer.",
            ],
            [
                "Lee et al. (2026) [25]",
                "AI_LectureNote: Post-ASR Workflow & Semantic Drift in Medical Lectures",
                "Evaluates LLM post-ASR workflow; improves English rendering but shows semantic drift.",
                "Four-lecture pilot with no teacher review stage before reaching students.",
                "Mandates two-stage teacher review of both transcript and notes to catch drift.",
            ],
            [
                "Tang et al. (2026) [26]",
                "Mitigating AI Risks in Computing Education via Lecture Curation",
                "Retrieves educator-verified lecture segments from Whisper transcripts (~900 students).",
                "Retrieves video segments only; does not generate structured notes or review workflow.",
                "Generates structured notes under teacher review; informs future Q&A retrieval (Ch. 5).",
            ],
        ],
        col_widths=[1.05, 1.35, 1.35, 1.25, 1.30],
        caption="Table 2.1: Comprehensive Literature Survey Summary (2023–2026)",
        font_size=8.5,
    )

    add_para(
        doc,
        "Synthesizing Table 2.1 reveals three recurring gaps across both recent research and commercial tools [3][4][5]: (1) hard-coded single-vendor AI pipelines instead of swappable local/cloud adapters; (2) unreviewed automated outputs that risk domain terminology errors and semantic drift [12][25]; and (3) absence of an institutional academic hierarchy tied to enrollment-based RBAC [14]. Chapter 3 details how Slate’s architecture resolves all three.",
    )

    add_sec_heading(doc, "2.2.4 Detailed Study-by-Study Relevance to Slate", level=3)
    studies_detail = [
        ("Bain et al. (2023) [16] — WhisperX: ", "Demonstrated that voice-activity-detection (VAD) chunking and forced alignment eliminate timestamp drift in long-form Whisper transcription. Slate adopts chunked preprocessing (600-second chunks with 5-second overlap) and binds segment startMs/endMs timestamps directly into the teacher’s TranscriptWorkspace."),
        ("Bhogale et al. (2023) [17] — Vistaar: ", "Established standardized Indian-language ASR benchmarks and showed fine-tuned Whisper models substantially improve Hindi recognition. Slate’s pluggable ProviderConfig registry enables institutions to benchmark and swap Indian-language STT models without modifying application code."),
        ("Ji et al. (2023) [12] & Huang et al. (2025) [21] — Hallucination Surveys: ", "Classified intrinsic and extrinsic hallucinations in NLG and concluded that automated detection alone cannot guarantee factual faithfulness. Slate translates this finding into a hard architectural rule: AI-generated notes remain in DRAFT state until manually reviewed and published by faculty."),
        ("Koenecke et al. (2024) [18] — Careless Whisper: ", "Audited Whisper outputs and found roughly 1% of transcriptions contained fabricated phrases, including harmful or nonsensical insertions during silence. Slate mitigates this through FFmpeg silence/normalization preprocessing and mandatory Gate 1 transcript review prior to note generation."),
        ("Pratap et al. (2024) [19] & Paik et al. (2025) [23] — MMS & HiKE: ", "Highlighted both the breadth of massively multilingual models and the specific challenges of intra-sentential code-switching. Slate captures explicit language hints (EN, HI, HINGLISH, AUTO) at upload time and persists languageMode metadata on every TranscriptVersion."),
        ("Case et al. (2024) [20] & Crawford and Parsell (2025) [22] — Value of Lectures: ", "Confirmed across multi-institutional studies that students rely on recorded lectures for conceptual revision, yet raw recordings lack indexability. Slate preserves the teacher’s live lecture as the primary source and transforms it into searchable, exportable study guides."),
        ("Zheng et al. (2026) [24] & Lee et al. (2026) [25] — Post-ASR Semantic Drift: ", "Showed that even LLM-based post-ASR correction introduces semantic drift and polarity flips in technical medical lectures when deployed without human sign-off. Slate preserves immutable version histories (v1, v2, ...) and requires explicit teacher approval at both transcript and notes stages."),
        ("Tang et al. (2026) [26] — Educator-Verified Curation: ", "Piloted LLM-driven retrieval over educator-verified Whisper transcripts with ~900 computing students, proving that grounding AI outputs in instructor-approved material mitigates educational AI risks. Slate establishes that verified repository today and positions RAG-based Q&A as its primary future extension."),
    ]
    for bp, txt in studies_detail:
        add_bullet(doc, bp, txt)

    # 2.3 SRS
    add_sec_heading(doc, "2.3 Software Requirements Specification (SRS)", level=2)
    add_para(
        doc,
        "This Software Requirements Specification defines the functional and non-functional requirements implemented and verified in Slate across its four operational roles: Administrator, Teacher, Student, and IT Operations / Background Worker.",
    )

    add_sec_heading(doc, "2.3.1 Functional Requirements — Administrator", level=3)
    add_bullet(doc, "FR-ADM-01 (User Provisioning & Lifecycle): ", "Create Teacher, Student, and Admin accounts with full name, institutional email, role, initial status (ACTIVE or INVITED), and temporary password (minimum 12 characters); filter/search accounts; reset passwords; and enable/disable accounts.")
    add_bullet(doc, "FR-ADM-02 (Academic Hierarchy Management): ", "Create, list, and archive Courses (code, title, description), Semesters (linked to Course with code, name, dates, active flag), and Subjects (linked to Semester with code, title, description).")
    add_bullet(doc, "FR-ADM-03 (Assignments & Enrollments): ", "Assign Teachers to Subjects (TeacherAssignment) and enroll Students into Semesters/Subjects (StudentEnrollment with ACTIVE/DROPPED/COMPLETED status), with the ability to update or remove mappings.")
    add_bullet(doc, "FR-ADM-04 (AI Provider Registry): ", "Register, update, enable/disable, and set default providers for STT, DIARIZATION, LLM, and AUDIO_PREPROCESSING using environment variable secretReference identifiers (never storing raw API keys in the database) and run safe connectivity tests.")
    add_bullet(doc, "FR-ADM-05 (System Health, Jobs & Audit): ", "Inspect live PostgreSQL and Redis/Valkey health latencies, monitor ProcessingRun statuses, retry failed jobs safely, permanently purge trashed lectures, and query paginated immutable AuditEvent logs.")

    add_sec_heading(doc, "2.3.2 Functional Requirements — Teacher", level=3)
    add_bullet(doc, "FR-TCH-01 (Scoped Lecture Upload): ", "View assigned subjects (/api/v1/academics/my-subjects) and upload audio-only lecture files (WAV, MP3, M4A, AAC, WebM, OGG/Opus up to 500 MB and 2 hours) with title, optional date, topic summary, and language hint (AUTO, EN, HI, HINGLISH).")
    add_bullet(doc, "FR-TCH-02 (Live Pipeline Monitoring & Notifications): ", "Track asynchronous processing stages (QUEUED, PREPROCESSING, TRANSCRIBING, DIARIZING, GENERATING_NOTES, REVIEW_REQUIRED) via Server-Sent Events (SSE) and receive in-app notifications upon completion or failure.")
    add_bullet(doc, "FR-TCH-03 (Transcript Review & Versioning): ", "Inspect timestamped transcript segments, edit segment text, rename speaker labels (e.g., Speaker 1 to Instructor), and save new TranscriptVersion records protected by serializable optimistic concurrency (HTTP 409 on conflict).")
    add_bullet(doc, "FR-TCH-04 (Notes Generation & Editorial Review): ", "Trigger LLM-based structured notes generation from the verified transcript, edit headings, overview, key points, definitions, methods, examples, and Q&A recap while in DRAFT, and save versioned NotesVersion snapshots.")
    add_bullet(doc, "FR-TCH-05 (Publication, Share Links & Recycle Bin): ", "Preview the student view, explicitly publish or unpublish lectures, generate and immediately revoke SHA-256 public ShareLinks, and soft-delete or restore lectures within the 30-day Recycle Bin.")

    add_sec_heading(doc, "2.3.3 Functional Requirements — Student", level=3)
    add_bullet(doc, "FR-STU-01 (Enrollment-Scoped Study Library): ", "View only enrolled subjects and lectures whose publicationStatus is PUBLISHED and deletedAt is null; draft, unpublished, and trashed lectures must remain strictly inaccessible (HTTP 403/404).")
    add_bullet(doc, "FR-STU-02 (Scoped Full-Text Search): ", "Search across published lecture titles, transcripts, and structured notes in English, Hindi, and Hinglish using PostgreSQL GIN full-text search.")
    add_bullet(doc, "FR-STU-03 (Read-Only Viewing & Multi-Format Export): ", "Read verified timestamped transcripts and structured study notes, stream audio via HTTP 206 range requests (when STUDENT_AUDIO_PLAYBACK_ENABLED is true), and export transcripts or notes as TXT, Markdown, DOCX, or PDF.")

    add_sec_heading(doc, "2.3.4 Functional Requirements — IT Operations & Background Worker", level=3)
    add_bullet(doc, "FR-OPS-01 (Transactional Outbox Reconciliation): ", "Continuously poll PENDING OutboxEvent rows and enqueue BullMQ jobs in Valkey/Redis so no uploaded lecture is orphaned.")
    add_bullet(doc, "FR-OPS-02 (Lease-Guarded Worker Execution): ", "Acquire time-bounded worker leases on ProcessingRun records, execute FFmpeg preprocessing/chunking, invoke STT/Diarization/LLM adapters, and recover expired leases cleanly.")
    add_bullet(doc, "FR-OPS-03 (30-Day Retention Purge): ", "Periodically identify trashed lectures past purgeAfter (30 days), delete private audio/export files from STORAGE_ROOT, and remove database records safely.")

    add_sec_heading(doc, "2.3.5 Non-Functional Requirements", level=3)
    add_styled_table(
        doc,
        ["Category", "Requirement & Measurable Implementation Standard"],
        [
            ["Security & Privacy", "Argon2id password hashing; 12-char minimum password; HttpOnly cookie sessions (480-min idle, 24-hr absolute TTL); CSRF tokens; Helmet CSP; rate limits on login, upload-init, exports, and shared routes; zero raw secrets in DB or logs."],
            ["Reliability & Integrity", "Transactional Outbox + BullMQ retries; serializable PostgreSQL optimistic concurrency (409 VERSION_CONFLICT); SHA-256 content integrity on uploaded assets; 30-day soft-delete Recycle Bin."],
            ["Performance & Scalability", "Non-blocking async AI worker pipeline; HTTP 206 byte-range audio streaming; PostgreSQL GIN indexes for full-text search; 256 KB JSON payload cap on standard API routes."],
            ["Maintainability", "TypeScript 5.9.3 strict mode across 9 monorepo packages; shared @slate/contracts Zod schemas; pluggable @slate/providers adapter factory; ESLint + Prettier enforcement."],
            ["Usability", "Responsive React 19 + Tailwind CSS UI with role-specific dashboards, live SSE progress indicators, notification bell popover, and clear accessible form labels."],
        ],
        col_widths=[1.6, 4.7],
        caption="Table 2.2: Non-Functional Requirements Specification",
        font_size=9.5,
    )

    # 2.4 Feasibility Study
    add_sec_heading(doc, "2.4 Feasibility Study", level=2)
    add_para(
        doc,
        "Before committing to the final architecture, the team evaluated Slate across technical, operational, and economic feasibility dimensions for an undergraduate college deployment:",
    )
    add_bullet(doc, "Technical Feasibility: ", "All core components—React 19, Node.js 24 LTS, PostgreSQL 18, Valkey 9.0.7, BullMQ, and FFmpeg 9.0.2—are mature, open-source technologies verified locally on Windows and Linux. Pluggable STT/LLM adapters allow deployment on either campus NVIDIA GPUs (local whisper-cli) or cloud APIs.")
    add_bullet(doc, "Operational Feasibility: ", "The UI mirrors familiar academic workflows (Course -> Semester -> Subject -> Lecture) with clear role separation. Teachers only need a browser and an audio recording; IT Admins gain live health metrics, job retry buttons, and an immutable audit log.")
    add_bullet(doc, "Economic Feasibility: ", "Unlike commercial per-seat SaaS subscriptions (e.g., Otter.ai [3] or Panopto [4]), Slate carries zero software licensing fees and allows institutions to control inference costs by running open-weight local models or capped API quotas.")
