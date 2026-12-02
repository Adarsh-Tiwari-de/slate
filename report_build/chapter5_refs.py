from doc_helpers import (
    add_chapter_heading,
    add_sec_heading,
    add_para,
    add_bullet,
    add_styled_table,
)


def build_chapter5_and_refs(doc):
    add_chapter_heading(doc, "CHAPTER 5: CONCLUSIONS, APPLICATIONS, AND FUTURE SCOPE", page_break=True)

    # 5.1
    add_sec_heading(doc, "5.1 Conclusions and Achieved Outcomes", level=2)
    add_para(
        doc,
        "The Slate project successfully addresses the three core institutional challenges of classroom lecture documentation: student cognitive split during live lectures [15], unindexed audio/video recordings that hinder exam revision, and the academic reliability risks posed by unverified AI-generated transcripts and summaries [12][18][25]. By uniting a six-level institutional hierarchy, strict enrollment-scoped RBAC [14], an asynchronous Valkey/BullMQ processing pipeline [9][10], replaceable STT/LLM adapters [1][2], and a mandatory two-stage teacher editorial gate, Slate delivers a trustworthy, self-hostable platform where faculty retain complete authority over published study material.",
    )
    add_para(
        doc,
        "All eleven engineering milestones (Milestones 0–10) have been implemented and verified against live PostgreSQL 18.6, Valkey 9.0.7, and FFmpeg 9.0.2 services, passing 73 unit tests, 14 integration tests, and 6 end-to-end Playwright browser acceptance suites. Table 5.1 summarizes the achieved outcomes of the platform.",
    )
    add_styled_table(
        doc,
        ["S. No.", "Expected & Achieved Outcome", "Verification Summary"],
        [
            ["1", "Browser-based academic platform", "Functional React 19 + TypeScript SPA with dedicated workspaces for Admins, Teachers, and Students."],
            ["2", "Six-level institutional hierarchy", "Relational PostgreSQL 18 + Prisma 7 data model organizing Course, Semester, Subject, and Lecture."],
            ["3", "Asynchronous STT and LLM queue", "Non-blocking Transactional Outbox + Valkey/BullMQ worker pipeline executing FFmpeg, STT, diarization, and LLM notes."],
            ["4", "Two-stage teacher editorial workflow", "Supervised workspace with versioned transcript/notes editors, 409 concurrency guard, and manual publication."],
            ["5", "Student revision & multi-format exports", "Enrollment-gated Student Portal with PostgreSQL GIN full-text search, TXT/MD/DOCX/PDF exports, and HTTP 206 audio playback."],
            ["6", "Replaceable local/cloud AI adapters", "Configurable provider registry using env secretReference identifiers for local GPU/whisper-cli or cloud APIs."],
            ["7", "Operational visibility & recovery", "Admin System Health, Processing Jobs retry console, immutable Audit Logs, revocable ShareLinks, and 30-day Recycle Bin."],
        ],
        col_widths=[0.6, 2.2, 3.5],
        caption="Table 5.1: Summary of Achieved Project Outcomes",
        font_size=9.0,
    )

    # 5.2
    add_sec_heading(doc, "5.2 Practical Applications", level=2)
    add_para(
        doc,
        "Slate’s architecture makes it directly applicable across diverse educational environments:",
    )
    add_bullet(
        doc,
        "1. Colleges and Universities: ",
        "Course- and semester-wise delivery of teacher-verified lecture transcripts and structured study notes across undergraduate (e.g., BCA, B.Tech) and postgraduate degree programmes.",
    )
    add_bullet(
        doc,
        "2. Student Revision and Institutional Archives: ",
        "Fast keyword lookup and structured revision for students who missed classes or are preparing for semester examinations [15], supported by a self-hosted, searchable repository of classroom recordings and verified notes across academic sessions.",
    )
    add_bullet(
        doc,
        "3. Faculty Note Preparation: ",
        "Substantial reduction of manual transcription and note-authoring effort for teachers while retaining full editorial authority over definitions, formulas, and worked examples before publication.",
    )
    add_bullet(
        doc,
        "4. Schools, Coaching Institutes, and Online Course Providers: ",
        "Reuse of the same supervised workflow by competitive coaching institutes and blended course providers to convert recorded sessions into downloadable PDF/DOCX study guides with controlled enrollment or revocable share-link access.",
    )

    # 5.3
    add_sec_heading(doc, "5.3 Future Scope", level=2)
    add_para(
        doc,
        "Building on Slate’s modular adapter and monorepo foundation, several high-impact extensions are planned for future iterations:",
    )
    add_bullet(
        doc,
        "Acoustic Modelling & Custom Domain Vocabularies: ",
        "Improving recognition accuracy in noisy classrooms through enhanced speaker diarization, acoustic fine-tuning, and subject-specific vocabularies for technical terminology in English, Hindi, and Hinglish lectures [17][23]. Because STT and LLM providers sit behind @slate/providers interfaces, newer models can be adopted without redesigning the core application.",
    )
    add_bullet(
        doc,
        "Multi-Level Study Outputs & Version Diffing: ",
        "Expanding beyond a single structured notes document to generate brief lecture overviews, formula and definition cheat-sheets, practice flashcards, and teacher-approved RAG question answering over published notes [26], alongside visual version diffing so faculty can compare and restore earlier revisions.",
    )
    add_bullet(
        doc,
        "Campus LMS & Single Sign-On (SSO) Integration: ",
        "Building connectors for institutional Learning Management Systems (Moodle, Google Classroom) and campus SSO identity providers (SAML/OIDC) to synchronize student enrollments and faculty assignments automatically.",
    )
    add_bullet(
        doc,
        "Offline Progressive Web App (PWA) & Aggregated Analytics: ",
        "Delivering a mobile-responsive PWA enabling teachers to record and upload audio directly from classroom devices and allowing students to read exported/bookmarked notes offline. Privacy-conscious, aggregated analytics will highlight which lecture topics and timestamps are revisited most frequently before exams without exposing individual student activity.",
    )

    # REFERENCES
    add_chapter_heading(doc, "REFERENCES", page_break=True)
    refs = [
        "[1] A. Radford, J. W. Kim, T. Xu, G. Brockman, C. McLeavey, and I. Sutskever, “Robust Speech Recognition via Large-Scale Weak Supervision,” arXiv preprint arXiv:2212.04356, Dec. 2022. Available: https://arxiv.org/abs/2212.04356",
        "[2] A. Vaswani et al., “Attention Is All You Need,” in Proc. Advances in Neural Information Processing Systems (NeurIPS), vol. 30, 2017. Available: https://arxiv.org/abs/1706.03762",
        "[3] Otter.ai, “Otter.ai for Education: Lecture Notes and Real-Time Transcription for Students and Teachers,” 2026. Available: https://otter.ai/education",
        "[4] Panopto, “Panopto Video Knowledge Platform for Training and Lecture Capture,” 2026. Available: https://www.panopto.com/",
        "[5] Google, “Use Live Captions in Google Meet,” Google Meet Help, 2026. Available: https://support.google.com/meet/answer/15077804",
        "[6] Meta Platforms, Inc., “React Documentation – The Library for Web and Native User Interfaces,” 2026. Available: https://react.dev/",
        "[7] OpenJS Foundation, “Node.js Documentation and API Reference,” 2026. Available: https://nodejs.org/docs/",
        "[8] The PostgreSQL Global Development Group, “PostgreSQL Documentation,” 2026. Available: https://www.postgresql.org/docs/",
        "[9] Taskforce.sh Inc., “BullMQ Documentation – Background Jobs and Message Queue for Node.js,” 2026. Available: https://docs.bullmq.io/",
        "[10] Redis Ltd., “Redis Documentation – In-Memory Data Store and Message Broker,” 2026. Available: https://redis.io/docs/latest/",
        "[11] G. Hinton et al., “Deep Neural Networks for Acoustic Modeling in Speech Recognition: The Shared Views of Four Research Groups,” IEEE Signal Processing Magazine, vol. 29, no. 6, pp. 82–97, Nov. 2012. Available: https://doi.org/10.1109/MSP.2012.2205597",
        "[12] Z. Ji et al., “Survey of Hallucination in Natural Language Generation,” ACM Computing Surveys, vol. 55, no. 12, Art. 248, 2023. Available: https://arxiv.org/abs/2202.03629",
        "[13] P. Lewis et al., “Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks,” in Proc. Advances in Neural Information Processing Systems (NeurIPS), vol. 33, 2020. Available: https://arxiv.org/abs/2005.11401",
        "[14] R. S. Sandhu, E. J. Coyne, H. L. Feinstein, and C. E. Youman, “Role-Based Access Control Models,” IEEE Computer, vol. 29, no. 2, pp. 38–47, Feb. 1996. Available: https://doi.org/10.1109/2.485845",
        "[15] P. A. Mueller and D. M. Oppenheimer, “The Pen Is Mightier Than the Keyboard: Advantages of Longhand Over Laptop Note Taking,” Psychological Science, vol. 25, no. 6, pp. 1159–1168, 2014. Available: https://doi.org/10.1177/0956797614524581",
        "[16] M. Bain, J. Huh, T. Han, and A. Zisserman, “WhisperX: Time-Accurate Speech Transcription of Long-Form Audio,” in Proc. Interspeech, 2023. Available: https://arxiv.org/abs/2303.00747",
        "[17] K. Bhogale et al., “Vistaar: Diverse Benchmarks and Training Sets for Indian Language ASR,” in Proc. Interspeech, 2023. Available: https://arxiv.org/abs/2305.15386",
        "[18] A. Koenecke, A. S. G. Choi, K. X. Mei, H. Schellmann, and M. Sloane, “Careless Whisper: Speech-to-Text Hallucination Harms,” in Proc. ACM Conf. Fairness, Accountability, and Transparency (FAccT), 2024. Available: https://doi.org/10.1145/3630106.3658996",
        "[19] V. Pratap et al., “Scaling Speech Technology to 1,000+ Languages,” Journal of Machine Learning Research, vol. 25, 2024. Available: https://arxiv.org/abs/2305.13516",
        "[20] J. M. Case, A. Agrawal, A. Abdalla, N. Pitterson, and J. McArthur, “Students’ experiences of the value of lectures for their learning: a close-up comparative study across four institutions,” Teaching in Higher Education, vol. 29, no. 6, pp. 1638–1656, 2024. Available: https://doi.org/10.1080/13562517.2022.2101096",
        "[21] L. Huang et al., “A Survey on Hallucination in Large Language Models: Principles, Taxonomy, Challenges, and Open Questions,” ACM Transactions on Information Systems, vol. 43, no. 2, 2025. Available: https://doi.org/10.1145/3703155",
        "[22] J. Crawford and M. Parsell, “Lectures in higher education: A 22-year systematic review,” Journal of Applied Learning and Teaching, vol. 8, no. 1, pp. 164–186, 2025. Available: https://doi.org/10.37074/jalt.2025.8.1.25",
        "[23] G. Paik, Y. Kim, S. Lee, S. Ahn, and C. Kim, “HiKE: Hierarchical Evaluation Framework for Korean-English Code-Switching Speech Recognition,” arXiv preprint arXiv:2509.24613, 2025. Available: https://arxiv.org/abs/2509.24613",
        "[24] X. Zheng, S. Dong, B. Phukon, M. Hasegawa-Johnson, and C. D. Yoo, “Towards Robust Dysarthric Speech Recognition: LLM-Agent Post-ASR Correction Beyond WER,” arXiv preprint arXiv:2601.21347, 2026. Available: https://arxiv.org/abs/2601.21347",
        "[25] K. Lee, D. Chang, S. Baek, T. Kim, and W. Yang, “AI_LectureNote: A Retrospective Pilot Study of a Post-ASR Workflow for English-Script Rendering and Semantic Drift in Korean-English Medical Lectures,” arXiv preprint arXiv:2607.17237, 2026. Available: https://arxiv.org/abs/2607.17237",
        "[26] O. Tang, A. Vassar, and J. Renzella, “Mitigating AI Risks in Computing Education via LLM-Driven Lecture Video Curation,” arXiv preprint arXiv:2608.16131, 2026. Available: https://arxiv.org/abs/2608.16131",
    ]
    for ref in refs:
        add_para(doc, ref, space_after=5)
