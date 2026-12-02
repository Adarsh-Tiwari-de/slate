import os
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, Circle, FancyArrowPatch

OUT_DIR = os.path.join(os.path.dirname(__file__), "diagrams")
os.makedirs(OUT_DIR, exist_ok=True)

plt.rcParams["font.family"] = "DejaVu Sans"
plt.rcParams["font.size"] = 9.5

NAVY = "#0F172A"
BLUE = "#2563EB"
LIGHT_BLUE = "#EFF6FF"
BORDER_BLUE = "#93C5FD"
GREEN = "#15803D"
LIGHT_GREEN = "#F0FDF4"
BORDER_GREEN = "#86EFAC"
AMBER = "#B45309"
LIGHT_AMBER = "#FFFBEB"
BORDER_AMBER = "#FCD34D"
SLATE_BG = "#F8FAFC"
SLATE_BORDER = "#CBD5E1"
PURPLE = "#6D28D9"
LIGHT_PURPLE = "#F5F3FF"
BORDER_PURPLE = "#C4B5FD"


def draw_box(ax, x, y, w, h, title, body="", fc=LIGHT_BLUE, ec=BLUE, title_color=NAVY, lw=1.4, fontsize_t=10, fontsize_b=8.5):
    box = FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.004,rounding_size=0.012", fc=fc, ec=ec, lw=lw)
    ax.add_patch(box)
    if body:
        ax.text(x + w / 2, y + h * 0.68, title, ha="center", va="center", fontsize=fontsize_t, fontweight="bold", color=title_color)
        ax.text(x + w / 2, y + h * 0.30, body, ha="center", va="center", fontsize=fontsize_b, color="#334155")
    else:
        ax.text(x + w / 2, y + h / 2, title, ha="center", va="center", fontsize=fontsize_t, fontweight="bold", color=title_color)


def arrow(ax, x1, y1, x2, y2, label="", color="#475569", style="-|>", ls="-", rad=0.0, lpos=(0, 0)):
    arr = FancyArrowPatch((x1, y1), (x2, y2), arrowstyle=style, mutation_scale=13, lw=1.3, color=color, linestyle=ls, connectionstyle=f"arc3,rad={rad}")
    ax.add_patch(arr)
    if label:
        mx, my = (x1 + x2) / 2 + lpos[0], (y1 + y2) / 2 + lpos[1]
        ax.text(mx, my, label, ha="center", va="center", fontsize=8.2, color=NAVY, bbox=dict(boxstyle="round,pad=0.15", fc="white", ec="none", alpha=0.88))


def make_fig_3_1_architecture():
    fig, ax = plt.subplots(figsize=(9.5, 6.8), dpi=300)
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.axis("off")
    ax.text(0.5, 0.965, "SLATE — Layered 4-Tier System Architecture", ha="center", va="center", fontsize=13, fontweight="bold", color=NAVY)

    # Layer 1: Client
    draw_box(ax, 0.04, 0.75, 0.92, 0.17, "", fc=LIGHT_BLUE, ec=BORDER_BLUE)
    ax.text(0.06, 0.895, "1. Client Presentation Layer (React 19 + TypeScript + Vite + Tailwind CSS)", fontsize=10, fontweight="bold", color=BLUE)
    draw_box(ax, 0.06, 0.77, 0.20, 0.095, "Admin Workspace", "Users, Academics,\nProviders, Jobs, Audit", fc="white", ec=BLUE, fontsize_t=9, fontsize_b=8)
    draw_box(ax, 0.285, 0.77, 0.20, 0.095, "Teacher Workspace", "Audio Upload, Transcript &\nNotes Editors, Publish", fc="white", ec=BLUE, fontsize_t=9, fontsize_b=8)
    draw_box(ax, 0.51, 0.77, 0.20, 0.095, "Student Portal", "Study Library, FTS Search,\nPDF/DOCX/MD Exports", fc="white", ec=BLUE, fontsize_t=9, fontsize_b=8)
    draw_box(ax, 0.735, 0.77, 0.20, 0.095, "Public Share View", "Unauthenticated Token\n(/shared/:token)", fc="white", ec=BLUE, fontsize_t=9, fontsize_b=8)

    # Layer 2: API
    draw_box(ax, 0.04, 0.51, 0.92, 0.18, "", fc=LIGHT_GREEN, ec=BORDER_GREEN)
    ax.text(0.06, 0.665, "2. Backend Application & API Layer (Node.js 24 LTS + Express REST API)", fontsize=10, fontweight="bold", color=GREEN)
    draw_box(ax, 0.06, 0.53, 0.27, 0.105, "Security & Auth Middleware", "HttpOnly Cookie Sessions, Argon2id,\nCSRF Protection, Helmet, Rate Limits", fc="white", ec=GREEN, fontsize_t=9, fontsize_b=8)
    draw_box(ax, 0.36, 0.53, 0.27, 0.105, "Domain & RBAC Policy Engine", "@slate/domain Policies, State\nMachines, Optimistic Concurrency", fc="white", ec=GREEN, fontsize_t=9, fontsize_b=8)
    draw_box(ax, 0.66, 0.53, 0.28, 0.105, "REST Routes & SSE Streams", "/api/v1/* Endpoints, Range Audio\nStreaming (206), SSE Job Progress", fc="white", ec=GREEN, fontsize_t=9, fontsize_b=8)

    # Layer 3: AI & Queue
    draw_box(ax, 0.04, 0.27, 0.92, 0.18, "", fc=LIGHT_AMBER, ec=BORDER_AMBER)
    ax.text(0.06, 0.425, "3. Asynchronous Queue & AI Processing Layer (Valkey/Redis + BullMQ + @slate/worker)", fontsize=10, fontweight="bold", color=AMBER)
    draw_box(ax, 0.06, 0.29, 0.27, 0.105, "Outbox & BullMQ Queue", "Transactional OutboxReconciler,\nLease Recovery & Retry Policies", fc="white", ec=AMBER, fontsize_t=9, fontsize_b=8)
    draw_box(ax, 0.36, 0.29, 0.27, 0.105, "Audio & STT Pipeline", "FFmpeg/FFprobe Validation,\nChunking, Whisper / OpenAI STT", fc="white", ec=AMBER, fontsize_t=9, fontsize_b=8)
    draw_box(ax, 0.66, 0.29, 0.28, 0.105, "Diarization & LLM Notes", "Speaker Attribution, Structured\nJSON Schema + Repair Retry", fc="white", ec=AMBER, fontsize_t=9, fontsize_b=8)

    # Layer 4: Data
    draw_box(ax, 0.04, 0.04, 0.92, 0.17, "", fc=LIGHT_PURPLE, ec=BORDER_PURPLE)
    ax.text(0.06, 0.185, "4. Persistence & Protected Storage Layer (PostgreSQL 18 + Prisma 7 ORM + Local Storage)", fontsize=10, fontweight="bold", color=PURPLE)
    draw_box(ax, 0.06, 0.06, 0.42, 0.10, "PostgreSQL 18 (via Prisma 7)", "20 Relational Models, GIN Full-Text Search Indexes,\nSerializable Transactions, Audit Events", fc="white", ec=PURPLE, fontsize_t=9, fontsize_b=8)
    draw_box(ax, 0.52, 0.06, 0.42, 0.10, "Protected Local Storage (@slate/storage)", "Content-Addressed Audio Assets (SHA-256),\nExported Artifacts, 30-Day Retention Purge", fc="white", ec=PURPLE, fontsize_t=9, fontsize_b=8)

    arrow(ax, 0.5, 0.75, 0.5, 0.69, "HTTPS / REST + SSE + Cookies", lpos=(0.16, 0))
    arrow(ax, 0.32, 0.51, 0.32, 0.45, "Outbox -> BullMQ", lpos=(-0.11, 0))
    arrow(ax, 0.65, 0.51, 0.65, 0.21, "Prisma & Streams", lpos=(-0.09, -0.10))
    arrow(ax, 0.32, 0.27, 0.32, 0.21, "Job State & Artifacts", lpos=(-0.12, 0))

    fig.tight_layout(pad=0.3)
    fig.savefig(os.path.join(OUT_DIR, "fig_3_1_architecture.png"), dpi=300)
    plt.close(fig)


def make_fig_3_2_hierarchy():
    fig, ax = plt.subplots(figsize=(9.5, 5.2), dpi=300)
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.axis("off")
    ax.text(0.5, 0.94, "SLATE — Six-Level Institutional Hierarchy & Scoping Model", ha="center", va="center", fontsize=12.5, fontweight="bold", color=NAVY)

    levels = [
        ("1. Institute", "Self-hosted deployment boundary\n(e.g., Echelon Institute of Technology)", LIGHT_PURPLE, PURPLE),
        ("2. Department", "Academic unit governance\n(e.g., Dept. of Computer Applications)", LIGHT_PURPLE, PURPLE),
        ("3. Course", "Course model (code, title)\n(e.g., BCA — Bachelor of Computer App.)", LIGHT_BLUE, BLUE),
        ("4. Semester", "Semester model (courseId, code, name)\n(e.g., SEM-05 / Autumn 2026)", LIGHT_BLUE, BLUE),
        ("5. Subject", "Subject model (semesterId, code, title)\n(e.g., BCG-313-V / Software Engg.)", LIGHT_GREEN, GREEN),
        ("6. Lecture", "Lecture model (audio, transcript, notes)\nScoped by course, semester & subject", LIGHT_AMBER, AMBER),
    ]
    y = 0.79
    for idx, (t, b, fc, ec) in enumerate(levels):
        draw_box(ax, 0.06, y, 0.46, 0.11, t, b, fc=fc, ec=ec, fontsize_t=9.5, fontsize_b=8)
        if idx < len(levels) - 1:
            arrow(ax, 0.29, y, 0.29, y - 0.03, color=NAVY)
        y -= 0.14

    draw_box(ax, 0.60, 0.56, 0.35, 0.18, "TeacherAssignment", "Links User (TEACHER) <-> Subject\nGrants upload, transcript edit,\nnotes generation & publish rights", fc=LIGHT_GREEN, ec=GREEN, fontsize_t=10, fontsize_b=8.5)
    draw_box(ax, 0.60, 0.25, 0.35, 0.18, "StudentEnrollment", "Links User (STUDENT) <-> Semester/Subject\nStatus: ACTIVE | DROPPED | COMPLETED\nGates read-only access to PUBLISHED", fc=LIGHT_BLUE, ec=BLUE, fontsize_t=10, fontsize_b=8.5)

    arrow(ax, 0.52, 0.285, 0.60, 0.65, "1 : N", lpos=(-0.03, 0.04))
    arrow(ax, 0.52, 0.285, 0.60, 0.34, "1 : N", lpos=(0.0, 0.03))
    arrow(ax, 0.52, 0.425, 0.60, 0.34, "1 : N", lpos=(0.02, 0.03))

    fig.tight_layout(pad=0.3)
    fig.savefig(os.path.join(OUT_DIR, "fig_3_2_hierarchy.png"), dpi=300)
    plt.close(fig)


def make_fig_3_3_er_diagram():
    fig, ax = plt.subplots(figsize=(10, 7.2), dpi=300)
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.axis("off")
    ax.text(0.5, 0.97, "SLATE — Entity-Relationship (ER) Diagram (20 Prisma Models)", ha="center", va="center", fontsize=13, fontweight="bold", color=NAVY)

    # Row 1: Identity & Auth
    draw_box(ax, 0.03, 0.77, 0.20, 0.14, "User", "id (PK), email (UQ),\nrole (ADMIN|TEACHER|STUDENT),\nstatus, passwordHash", fc=LIGHT_BLUE, ec=BLUE, fontsize_t=9.5, fontsize_b=7.8)
    draw_box(ax, 0.28, 0.82, 0.18, 0.10, "Session", "id (PK), userId (FK),\ntokenHash, csrfTokenHash", fc=SLATE_BG, ec=SLATE_BORDER, fontsize_t=9, fontsize_b=7.5)
    draw_box(ax, 0.28, 0.70, 0.18, 0.10, "AuditEvent", "id (PK), actorUserId (FK),\naction, resourceType, metadata", fc=SLATE_BG, ec=SLATE_BORDER, fontsize_t=9, fontsize_b=7.5)
    draw_box(ax, 0.03, 0.58, 0.20, 0.11, "Notification", "id (PK), userId (FK),\ntype, title, readAt", fc=SLATE_BG, ec=SLATE_BORDER, fontsize_t=9, fontsize_b=7.5)

    # Row 1 Right: Academic Hierarchy
    draw_box(ax, 0.53, 0.82, 0.19, 0.10, "Course", "id (PK), code (UQ),\ntitle, isArchived", fc=LIGHT_PURPLE, ec=PURPLE, fontsize_t=9.5, fontsize_b=7.8)
    draw_box(ax, 0.77, 0.82, 0.20, 0.10, "Semester", "id (PK), courseId (FK),\ncode, name, isActive", fc=LIGHT_PURPLE, ec=PURPLE, fontsize_t=9.5, fontsize_b=7.8)
    draw_box(ax, 0.77, 0.66, 0.20, 0.11, "Subject", "id (PK), semesterId (FK),\ncode, title, isArchived", fc=LIGHT_PURPLE, ec=PURPLE, fontsize_t=9.5, fontsize_b=7.8)
    draw_box(ax, 0.53, 0.66, 0.19, 0.11, "TeacherAssignment /\nStudentEnrollment", "userId (FK), subjectId (FK),\nsemesterId (FK), status", fc=LIGHT_GREEN, ec=GREEN, fontsize_t=8.5, fontsize_b=7.5)

    # Center: Lecture
    draw_box(ax, 0.36, 0.44, 0.28, 0.16, "Lecture (Core Aggregate)", "id (PK), title, courseId, semesterId,\nsubjectId, ownerTeacherId (FK),\nprocessingStatus, publicationStatus,\nactiveTranscriptVersionId, activeNotesVersionId", fc=LIGHT_AMBER, ec=AMBER, fontsize_t=9.5, fontsize_b=7.8)

    # Left-Middle: Upload, Assets, Processing
    draw_box(ax, 0.03, 0.40, 0.23, 0.12, "UploadSession", "id (PK), teacherId, subjectId,\nstorageKey, status, lectureId", fc=SLATE_BG, ec=SLATE_BORDER, fontsize_t=9, fontsize_b=7.5)
    draw_box(ax, 0.03, 0.24, 0.23, 0.12, "LectureAsset", "id (PK), lectureId (FK),\nkind, storageKey, sha256", fc=SLATE_BG, ec=SLATE_BORDER, fontsize_t=9, fontsize_b=7.5)
    draw_box(ax, 0.03, 0.06, 0.23, 0.13, "ProcessingRun &\nOutboxEvent", "run: id, lectureId, status, stage\noutbox: eventType, payload", fc=LIGHT_AMBER, ec=AMBER, fontsize_t=8.8, fontsize_b=7.5)

    # Center-Bottom: Transcript & Notes
    draw_box(ax, 0.34, 0.23, 0.28, 0.13, "TranscriptVersion", "id (PK), lectureId (FK), versionNumber,\nsource, status, languageMode", fc=LIGHT_BLUE, ec=BLUE, fontsize_t=9.5, fontsize_b=7.8)
    draw_box(ax, 0.34, 0.05, 0.28, 0.13, "TranscriptSpeaker &\nTranscriptSegment", "speaker: displayLabel, kind\nsegment: startMs, endMs, text", fc=LIGHT_BLUE, ec=BLUE, fontsize_t=8.8, fontsize_b=7.5)

    # Right-Bottom: Notes, ShareLink, ProviderConfig
    draw_box(ax, 0.69, 0.36, 0.28, 0.14, "NotesVersion", "id (PK), lectureId (FK),\ntranscriptVersionId (FK),\ncontentJson, renderedMarkdown", fc=LIGHT_GREEN, ec=GREEN, fontsize_t=9.5, fontsize_b=7.8)
    draw_box(ax, 0.69, 0.19, 0.28, 0.12, "ShareLink", "id (PK), lectureId (FK),\ntokenHash (UQ), revokedAt, expiresAt", fc=SLATE_BG, ec=SLATE_BORDER, fontsize_t=9, fontsize_b=7.5)
    draw_box(ax, 0.69, 0.05, 0.28, 0.10, "ProviderConfig", "id (PK), providerType, providerId,\nsecretReference, configurationJson", fc=SLATE_BG, ec=SLATE_BORDER, fontsize_t=9, fontsize_b=7.5)

    # Relations (spaced cleanly in gaps between boxes)
    arrow(ax, 0.235, 0.87, 0.275, 0.87, "1:N", lpos=(0, 0.025))
    arrow(ax, 0.235, 0.79, 0.275, 0.75, "1:N", lpos=(0, 0.025))
    arrow(ax, 0.13, 0.765, 0.13, 0.695, "1:N", lpos=(0.025, 0))
    arrow(ax, 0.725, 0.87, 0.765, 0.87, "1:N", lpos=(0, 0.025))
    arrow(ax, 0.87, 0.815, 0.87, 0.775, "1:N", lpos=(0.025, 0))
    arrow(ax, 0.765, 0.715, 0.725, 0.715, "1:N", lpos=(0, 0.025))
    arrow(ax, 0.235, 0.77, 0.525, 0.72, "1:N", lpos=(-0.10, 0.015))
    arrow(ax, 0.79, 0.655, 0.645, 0.555, "1:N", lpos=(0.03, -0.01))
    arrow(ax, 0.22, 0.765, 0.355, 0.555, "owns", lpos=(-0.035, 0.01))
    arrow(ax, 0.265, 0.46, 0.355, 0.50, "1:1", lpos=(0, 0.025))
    arrow(ax, 0.355, 0.45, 0.265, 0.31, "1:N", lpos=(-0.025, 0.02))
    arrow(ax, 0.375, 0.435, 0.265, 0.135, "1:N", lpos=(-0.03, 0.02))
    arrow(ax, 0.48, 0.435, 0.48, 0.365, "1:N", lpos=(0.025, 0))
    arrow(ax, 0.48, 0.225, 0.48, 0.185, "1:N", lpos=(0.025, 0))
    arrow(ax, 0.645, 0.48, 0.685, 0.43, "1:N", lpos=(0, 0.025))
    arrow(ax, 0.625, 0.30, 0.685, 0.39, "1:N", lpos=(0, -0.028))
    arrow(ax, 0.645, 0.435, 0.685, 0.255, "1:N", lpos=(0.025, 0.02))

    fig.tight_layout(pad=0.3)
    fig.savefig(os.path.join(OUT_DIR, "fig_3_3_er_diagram.png"), dpi=300)
    plt.close(fig)


def make_fig_3_4_dfd_level0():
    fig, ax = plt.subplots(figsize=(10.0, 5.4), dpi=300)
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.axis("off")
    ax.text(0.5, 0.94, "SLATE — Data Flow Diagram (DFD Level 0 — Context Diagram)", ha="center", va="center", fontsize=12.5, fontweight="bold", color=NAVY)

    draw_box(ax, 0.03, 0.68, 0.20, 0.16, "Administrator", "External Entity", fc=LIGHT_PURPLE, ec=PURPLE)
    draw_box(ax, 0.03, 0.12, 0.20, 0.16, "Teacher", "External Entity", fc=LIGHT_GREEN, ec=GREEN)
    draw_box(ax, 0.77, 0.68, 0.20, 0.16, "Student", "External Entity", fc=LIGHT_BLUE, ec=BLUE)
    draw_box(ax, 0.77, 0.12, 0.20, 0.16, "STT & LLM Providers", "External AI Services\n(Local GPU / Cloud API)", fc=LIGHT_AMBER, ec=AMBER)

    c = Circle((0.5, 0.48), 0.135, fc=LIGHT_BLUE, ec=BLUE, lw=2)
    ax.add_patch(c)
    ax.text(0.5, 0.48, "0\nSLATE\nPlatform", ha="center", va="center", fontsize=11, fontweight="bold", color=NAVY)

    arrow(ax, 0.235, 0.77, 0.38, 0.56, "Users, Hierarchy,\nProviders, Retries", lpos=(0.03, 0.075))
    arrow(ax, 0.365, 0.51, 0.235, 0.70, "Audit Logs, Health", lpos=(-0.05, -0.055))
    arrow(ax, 0.235, 0.23, 0.37, 0.42, "Audio, Edits, Publish", lpos=(-0.03, 0.06))
    arrow(ax, 0.39, 0.39, 0.235, 0.18, "Drafts, Alerts", lpos=(0.045, -0.055))
    arrow(ax, 0.62, 0.56, 0.765, 0.76, "Published Notes,\nPDF/DOCX Exports", lpos=(-0.03, 0.07))
    arrow(ax, 0.765, 0.70, 0.635, 0.50, "Search Queries", lpos=(0.045, -0.05))
    arrow(ax, 0.625, 0.41, 0.765, 0.23, "Audio Chunks,\nVerified Transcript", lpos=(0.035, 0.065))
    arrow(ax, 0.765, 0.17, 0.61, 0.37, "Timestamps,\nDraft Notes JSON", lpos=(-0.045, -0.06))

    fig.tight_layout(pad=0.3)
    fig.savefig(os.path.join(OUT_DIR, "fig_3_4_dfd_level0.png"), dpi=300)
    plt.close(fig)


def make_fig_3_5_dfd_level1():
    fig, ax = plt.subplots(figsize=(9.8, 6.2), dpi=300)
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.axis("off")
    ax.text(0.5, 0.95, "SLATE — Data Flow Diagram (DFD Level 1)", ha="center", va="center", fontsize=12.5, fontweight="bold", color=NAVY)

    # Processes
    draw_box(ax, 0.05, 0.70, 0.22, 0.14, "1.0 Auth & RBAC", "Login, Argon2id,\nSession & CSRF", fc=LIGHT_BLUE, ec=BLUE)
    draw_box(ax, 0.39, 0.70, 0.22, 0.14, "2.0 Academic Setup", "Courses, Semesters,\nSubjects, Enrollments", fc=LIGHT_PURPLE, ec=PURPLE)
    draw_box(ax, 0.73, 0.70, 0.22, 0.14, "3.0 Audio Upload", "FFprobe Audio-Only\nCheck & Storage", fc=LIGHT_GREEN, ec=GREEN)
    draw_box(ax, 0.73, 0.39, 0.22, 0.15, "4.0 Async AI Pipeline", "Outbox -> BullMQ ->\nSTT + Diarization + LLM", fc=LIGHT_AMBER, ec=AMBER)
    draw_box(ax, 0.39, 0.39, 0.22, 0.15, "5.0 Editorial Review", "Transcript & Notes\nVersioning + Publish", fc=LIGHT_GREEN, ec=GREEN)
    draw_box(ax, 0.05, 0.39, 0.22, 0.15, "6.0 Student Delivery", "Scoped FTS Search,\nPDF/DOCX, ShareLink", fc=LIGHT_BLUE, ec=BLUE)

    # Data Stores
    draw_box(ax, 0.05, 0.08, 0.22, 0.11, "D1: Users & Sessions", "PostgreSQL", fc=SLATE_BG, ec=NAVY)
    draw_box(ax, 0.30, 0.08, 0.22, 0.11, "D2: Academics & Lectures", "PostgreSQL", fc=SLATE_BG, ec=NAVY)
    draw_box(ax, 0.55, 0.08, 0.20, 0.11, "D3: Versions & Jobs", "PostgreSQL + Redis", fc=SLATE_BG, ec=NAVY)
    draw_box(ax, 0.78, 0.08, 0.18, 0.11, "D4: Audio Storage", "Protected Disk", fc=SLATE_BG, ec=NAVY)

    arrow(ax, 0.27, 0.77, 0.39, 0.77, "Admin Scope")
    arrow(ax, 0.61, 0.77, 0.73, 0.77, "Subject Scope")
    arrow(ax, 0.84, 0.70, 0.84, 0.54, "Queued Run")
    arrow(ax, 0.73, 0.465, 0.61, 0.465, "Drafts")
    arrow(ax, 0.39, 0.465, 0.27, 0.465, "Published")

    arrow(ax, 0.16, 0.70, 0.16, 0.19, "")
    arrow(ax, 0.50, 0.70, 0.41, 0.19, "")
    arrow(ax, 0.84, 0.39, 0.65, 0.19, "")
    arrow(ax, 0.88, 0.70, 0.88, 0.19, "")
    arrow(ax, 0.50, 0.39, 0.62, 0.19, "")
    arrow(ax, 0.16, 0.39, 0.36, 0.19, "")

    fig.tight_layout(pad=0.3)
    fig.savefig(os.path.join(OUT_DIR, "fig_3_5_dfd_level1.png"), dpi=300)
    plt.close(fig)


def make_fig_3_6_use_case():
    fig, ax = plt.subplots(figsize=(9.5, 6.2), dpi=300)
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.axis("off")
    ax.text(0.5, 0.95, "SLATE — Use Case Diagram", ha="center", va="center", fontsize=12.5, fontweight="bold", color=NAVY)

    # System boundary
    draw_box(ax, 0.24, 0.06, 0.52, 0.84, "", fc="#FFFFFF", ec=NAVY, lw=1.6)
    ax.text(0.50, 0.875, "SLATE Platform Boundary", ha="center", va="center", fontsize=10, fontweight="bold", color=NAVY)

    # Actors
    draw_box(ax, 0.03, 0.68, 0.16, 0.12, "Administrator", "Actor", fc=LIGHT_PURPLE, ec=PURPLE)
    draw_box(ax, 0.03, 0.34, 0.16, 0.12, "Teacher", "Actor", fc=LIGHT_GREEN, ec=GREEN)
    draw_box(ax, 0.81, 0.62, 0.16, 0.12, "Student", "Actor", fc=LIGHT_BLUE, ec=BLUE)
    draw_box(ax, 0.81, 0.22, 0.16, 0.12, "Background\nWorker", "System Actor", fc=LIGHT_AMBER, ec=AMBER)

    ucs = [
        (0.50, 0.79, "Manage Users, Courses, Semesters & Subjects", LIGHT_PURPLE, PURPLE),
        (0.50, 0.69, "Configure AI Providers & Monitor Jobs / Audit", LIGHT_PURPLE, PURPLE),
        (0.50, 0.57, "Upload Audio-Only Lecture Recording", LIGHT_GREEN, GREEN),
        (0.50, 0.47, "Review & Edit Timestamped Transcript (v1..vN)", LIGHT_GREEN, GREEN),
        (0.50, 0.37, "Generate, Edit & Publish Structured Notes", LIGHT_GREEN, GREEN),
        (0.50, 0.27, "Manage Share Links & 30-Day Recycle Bin", LIGHT_GREEN, GREEN),
        (0.50, 0.17, "Search, Read Notes & Export PDF/DOCX/TXT", LIGHT_BLUE, BLUE),
        (0.50, 0.09, "Execute Async STT, Diarization & LLM Jobs", LIGHT_AMBER, AMBER),
    ]
    for cx, cy, label, fc, ec in ucs:
        draw_box(ax, cx - 0.22, cy - 0.033, 0.44, 0.066, label, fc=fc, ec=ec, fontsize_t=8.8)

    # Links
    for cy in [0.79, 0.69, 0.27]:
        arrow(ax, 0.19, 0.74, 0.28, cy, style="-", color=PURPLE)
    for cy in [0.57, 0.47, 0.37, 0.27]:
        arrow(ax, 0.19, 0.40, 0.28, cy, style="-", color=GREEN)
    arrow(ax, 0.81, 0.68, 0.72, 0.17, style="-", color=BLUE)
    arrow(ax, 0.81, 0.28, 0.72, 0.09, style="-", color=AMBER)

    fig.tight_layout(pad=0.3)
    fig.savefig(os.path.join(OUT_DIR, "fig_3_6_use_case.png"), dpi=300)
    plt.close(fig)


def make_fig_3_7_sequence_pipeline():
    fig, ax = plt.subplots(figsize=(9.8, 6.6), dpi=300)
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.axis("off")
    ax.text(0.5, 0.96, "SLATE — Sequence Diagram: Asynchronous STT & LLM Processing Pipeline", ha="center", va="center", fontsize=12.5, fontweight="bold", color=NAVY)

    actors = [
        (0.08, "Teacher\n(Web UI)"),
        (0.26, "Express\nREST API"),
        (0.45, "PostgreSQL\n& Outbox"),
        (0.64, "Valkey /\nBullMQ"),
        (0.82, "Worker &\nFFmpeg"),
        (0.95, "STT / LLM\nAdapters"),
    ]
    for x, name in actors:
        draw_box(ax, x - 0.065, 0.84, 0.13, 0.08, name, fc=LIGHT_BLUE, ec=BLUE, fontsize_t=8.5)
        ax.plot([x, x], [0.06, 0.84], linestyle="--", color="#94A3B8", lw=1.1)

    steps = [
        (0.79, 0.08, 0.26, "1. POST /lectures/uploads + PUT audio"),
        (0.72, 0.26, 0.82, "2. FFprobe audio-only validation"),
        (0.65, 0.26, 0.45, "3. Save Lecture, ProcessingRun, OutboxEvent"),
        (0.58, 0.82, 0.45, "4. OutboxReconciler polls PENDING events"),
        (0.51, 0.45, 0.64, "5. Enqueue BullMQ job (lecture-processing)"),
        (0.44, 0.64, 0.82, "6. Worker acquires lease & preprocesses WAV"),
        (0.37, 0.82, 0.95, "7. Invoke STT + Diarization adapters"),
        (0.30, 0.82, 0.95, "8. Invoke LLM structured notes + repair"),
        (0.23, 0.82, 0.45, "9. Persist Transcript v1, Notes v1, Notification"),
        (0.16, 0.26, 0.08, "10. SSE /events -> REVIEW_REQUIRED"),
        (0.09, 0.08, 0.26, "11. Teacher edits & POST /publish"),
    ]
    for y, x1, x2, lbl in steps:
        arrow(ax, x1, y, x2, y, lbl, lpos=(0, 0.022), color=NAVY)

    fig.tight_layout(pad=0.3)
    fig.savefig(os.path.join(OUT_DIR, "fig_3_7_sequence_pipeline.png"), dpi=300)
    plt.close(fig)


def make_fig_3_8_editorial_workflow():
    fig, ax = plt.subplots(figsize=(9.5, 6.0), dpi=300)
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.axis("off")
    ax.text(0.5, 0.95, "SLATE — 8-Step Teacher-Supervised Editorial Workflow", ha="center", va="center", fontsize=12.5, fontweight="bold", color=NAVY)

    left = [
        ("1. Institution & Access Setup", "Admin configures hierarchy, teachers,\nenrollments & AI provider references", LIGHT_PURPLE, PURPLE),
        ("2. Lecture Audio Upload", "Teacher uploads audio-only lecture\nunder an assigned subject", LIGHT_GREEN, GREEN),
        ("3. Queued Speech-to-Text", "Valkey/BullMQ worker runs FFmpeg\n& STT adapter asynchronously", LIGHT_AMBER, AMBER),
        ("4. Teacher Transcript Review", "Teacher verifies timestamps, renames\nspeakers & saves verified transcript", LIGHT_GREEN, GREEN),
    ]
    right = [
        ("8. Student Access & IT Ops", "Enrolled students search, read & export;\nAdmin/IT monitor logs & retry jobs", LIGHT_BLUE, BLUE),
        ("7. Manual Publication", "Teacher publishes approved notes;\ndrafts stay hidden until published", LIGHT_GREEN, GREEN),
        ("6. Teacher Notes Review", "Teacher edits headings, definitions,\nmethods & examples in draft state", LIGHT_GREEN, GREEN),
        ("5. AI Notes Generation", "LLM adapter drafts topic-based notes\nfrom the teacher-verified transcript", LIGHT_AMBER, AMBER),
    ]
    y_coords = [0.76, 0.54, 0.32, 0.10]
    for idx, y in enumerate(y_coords):
        t, b, fc, ec = left[idx]
        draw_box(ax, 0.06, y, 0.38, 0.14, t, b, fc=fc, ec=ec, fontsize_t=9.5, fontsize_b=8.2)
        t2, b2, fc2, ec2 = right[idx]
        draw_box(ax, 0.56, y, 0.38, 0.14, t2, b2, fc=fc2, ec=ec2, fontsize_t=9.5, fontsize_b=8.2)

    # Arrows down left column
    for y in [0.76, 0.54, 0.32]:
        arrow(ax, 0.25, y, 0.25, y - 0.08, color=NAVY)
    # Bottom across
    arrow(ax, 0.44, 0.17, 0.56, 0.17, "Gate 1:\nVerified", lpos=(0, 0.045), color=GREEN)
    # Arrows up right column
    for y in [0.24, 0.46, 0.68]:
        arrow(ax, 0.75, y, 0.75, y + 0.08, color=NAVY)
    # Gate 2 label
    ax.text(0.75, 0.675, "Gate 2: Approved", ha="center", va="center", fontsize=8, fontweight="bold", color=GREEN, bbox=dict(boxstyle="round,pad=0.15", fc="white", ec=GREEN))

    fig.tight_layout(pad=0.3)
    fig.savefig(os.path.join(OUT_DIR, "fig_3_8_editorial_workflow.png"), dpi=300)
    plt.close(fig)


if __name__ == "__main__":
    make_fig_3_1_architecture()
    make_fig_3_2_hierarchy()
    make_fig_3_3_er_diagram()
    make_fig_3_4_dfd_level0()
    make_fig_3_5_dfd_level1()
    make_fig_3_6_use_case()
    make_fig_3_7_sequence_pipeline()
    make_fig_3_8_editorial_workflow()
    print("All 8 diagrams generated in:", OUT_DIR)
