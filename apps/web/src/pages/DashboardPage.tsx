import type { LectureSummaryDto, ScopedSubjectDto } from "@slate/contracts";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowRight,
  BookOpen,
  Check,
  Cpu,
  FileAudio,
  FileText,
  FolderOpen,
  GraduationCap,
  Layers,
  Mic,
  Search,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { apiRequest, type ApiClientError } from "../lib/api-client";
import { useAuth } from "../lib/use-auth";

type StepStatus = "completed" | "active" | "upcoming";

interface ChecklistItem {
  id: string;
  title: string;
  description: string;
  status: StepStatus;
  to?: string;
  icon: typeof Check;
}

interface CardConfig {
  title: string;
  description: string;
  checklist: ChecklistItem[];
}

function ChecklistRow({ item }: { item: ChecklistItem }) {
  const Icon = item.icon;
  const isUpcoming = item.status === "upcoming";

  const badge =
    item.status === "completed" ? (
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#16A34A] text-white">
        <Check className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
      </span>
    ) : item.status === "active" ? (
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EFF6FF] text-[#2563EB]">
        <Icon className="h-4 w-4" aria-hidden="true" />
      </span>
    ) : (
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F3F4F6] text-[#6B7280]">
        <Icon className="h-4 w-4" aria-hidden="true" />
      </span>
    );

  const inner = (
    <div
      className={`flex items-start gap-3.5 py-3.5 px-1 transition-colors ${
        isUpcoming ? "opacity-50" : item.to ? "hover:bg-[#F9FAFB] rounded-lg" : ""
      }`}
    >
      {badge}
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-[#111827] leading-snug">{item.title}</div>
        <p className="text-xs text-[#6B7280] mt-0.5 leading-relaxed">{item.description}</p>
      </div>
    </div>
  );

  if (item.to && !isUpcoming) {
    return (
      <Link to={item.to} className="block">
        {inner}
      </Link>
    );
  }

  return <div>{inner}</div>;
}

function formatDuration(durationMs: number | null): string {
  if (durationMs === null) return "Audio";
  const totalSec = Math.round(durationMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function DashboardPage() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [studentSearch, setStudentSearch] = useState("");
  const subjectsQuery = useQuery<{ items: ScopedSubjectDto[] }, ApiClientError>({
    queryKey: ["academics", "my-subjects", session?.user.id ?? ""],
    queryFn: ({ signal }) =>
      apiRequest<{ items: ScopedSubjectDto[] }>("/api/v1/academics/my-subjects", { signal }),
    enabled: Boolean(session),
    retry: false,
  });

  const lecturesQuery = useQuery<{ items: LectureSummaryDto[] }, ApiClientError>({
    queryKey: ["lectures", "dashboard", session?.user.id ?? ""],
    queryFn: ({ signal }) =>
      apiRequest<{ items: LectureSummaryDto[] }>("/api/v1/lectures", { signal }),
    enabled: Boolean(session),
    retry: false,
  });

  if (!session) {
    return null;
  }

  const { user, permissions } = session;
  const subjects = Array.isArray(subjectsQuery.data?.items) ? subjectsQuery.data.items : [];
  const lectures = Array.isArray(lecturesQuery.data?.items) ? lecturesQuery.data.items : [];

  const hasSubjects = subjects.length > 0;
  const hasLectures = lectures.length > 0;
  const hasCompletedLecture = lectures.some(
    (l) => l.processingStatus === "COMPLETED" || l.processingStatus === "REVIEW_REQUIRED",
  );
  const hasPublishedLecture = lectures.some((l) => l.publicationStatus === "PUBLISHED");
  const latestLecture = lectures[0];

  if (user.role === "STUDENT") {
    return (
      <div className="space-y-10">
        {/* Top Header + Quick Search */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-heading text-2xl font-bold tracking-tight text-[#111827]">
              Welcome, {user.displayName}
            </h1>
            <p className="text-sm text-[#6B7280] mt-1">
              Your enrolled subjects and published lectures
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const q = studentSearch.trim();
              navigate(q ? `/lectures?q=${encodeURIComponent(q)}` : "/lectures");
            }}
            className="relative w-full sm:w-72"
          >
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#9CA3AF]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={studentSearch}
              onChange={(e) => setStudentSearch(e.target.value)}
              placeholder="Search lectures & notes..."
              aria-label="Search lectures and notes"
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] pl-9 pr-3 py-2 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#2563EB] focus:outline-none shadow-xs"
            />
          </form>
        </div>

        {/* 2-Card Content-First Layout (Enrolled Subjects + Published Lectures) */}
        <section
          aria-label="Student subjects and lectures"
          className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start"
        >
          {/* Card 1: Enrolled Subjects */}
          <article className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] shadow-xs overflow-hidden flex flex-col">
            <div className="h-[140px] bg-[#ECFDF5] px-5 pt-4 flex items-end justify-center overflow-hidden">
              <div className="w-full rounded-t-xl border border-b-0 border-[#D1FAE5] bg-white px-4 py-3 shadow-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#047857]">
                    Enrolled Subjects
                  </span>
                  <span className="rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-medium text-[#16A34A]">
                    {subjects.length} active
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(subjects.length > 0
                    ? subjects.slice(0, 3).map((s) => `${s.subjectCode} · ${s.subjectTitle}`)
                    : ["No subjects yet"]
                  ).map((label) => (
                    <span
                      key={label}
                      className="inline-flex items-center rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-1 text-[11px] font-medium text-[#111827] truncate max-w-full"
                    >
                      {label}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <h2 className="font-heading text-[17px] font-bold text-[#111827]">
                  Your Subjects
                </h2>
                <p className="text-sm text-[#6B7280] mt-1">
                  Select a subject to view its published lectures and notes.
                </p>
              </div>

              {subjectsQuery.isLoading ? (
                <p className="text-sm text-[#6B7280]">Loading subjects...</p>
              ) : subjects.length === 0 ? (
                <p className="text-sm text-[#6B7280] border-t border-[#F3F4F6] pt-4">
                  You are not enrolled in any active subjects yet.
                </p>
              ) : (
                <div className="divide-y divide-[#F3F4F6] border-t border-[#F3F4F6]">
                  {subjects.map((subj) => {
                    const count = lectures.filter((l) => l.subjectId === subj.subjectId).length;
                    return (
                      <Link
                        key={subj.subjectId}
                        to={`/lectures?subjectId=${encodeURIComponent(subj.subjectId)}`}
                        className="group flex items-center justify-between gap-3 py-3.5 px-1 hover:bg-[#F9FAFB] rounded-lg transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#111827] group-hover:text-[#2563EB] truncate">
                            {subj.subjectCode} · {subj.subjectTitle}
                          </div>
                          <div className="text-xs text-[#6B7280] mt-0.5 truncate">
                            {subj.courseTitle} · {subj.semesterName}
                          </div>
                        </div>
                        <span className="shrink-0 rounded-full bg-[#F3F4F6] px-2.5 py-0.5 text-xs font-medium text-[#374151]">
                          {count} {count === 1 ? "lecture" : "lectures"}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          </article>

          {/* Card 2 (2 cols wide): Published Lectures */}
          <article className="lg:col-span-2 rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] shadow-xs overflow-hidden flex flex-col">
            <div className="h-[140px] bg-[#EFF6FF] px-6 pt-4 flex items-end justify-center overflow-hidden">
              <div className="w-full rounded-t-xl border border-b-0 border-[#DBEAFE] bg-white px-5 py-3.5 shadow-xs space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-[#2563EB]" />
                    <span className="text-xs font-semibold text-[#111827] truncate">
                      {latestLecture?.title ?? "Published Lecture Library"}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-[#6B7280]">
                    {latestLecture ? formatDuration(latestLecture.durationMs) : "Ready"}
                  </span>
                </div>
                <div className="flex items-center gap-1 h-5" aria-hidden="true">
                  {[35, 65, 90, 50, 80, 40, 95, 70, 55, 85, 45, 75, 60, 88, 52, 68, 42, 78, 62, 84].map(
                    (heightPct, idx) => (
                      <span
                        key={idx}
                        style={{ height: `${heightPct}%` }}
                        className={`flex-1 rounded-full ${
                          idx < 11 ? "bg-[#2563EB]" : "bg-[#DBEAFE]"
                        }`}
                      />
                    ),
                  )}
                </div>
                <div className="text-[11px] text-[#6B7280] truncate">
                  {latestLecture
                    ? `${latestLecture.subjectCode} · ${latestLecture.ownerTeacherName} — Transcript & grounded study notes ready`
                    : "Published lectures, audio playback, and study notes will appear here"}
                </div>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <div className="flex items-baseline justify-between gap-4">
                <div>
                  <h2 className="font-heading text-[17px] font-bold text-[#111827]">
                    Published Lectures
                  </h2>
                  <p className="text-sm text-[#6B7280] mt-1">
                    Jump straight into lecture transcripts, audio playback, and study notes.
                  </p>
                </div>
                <Link
                  to="/lectures"
                  className="shrink-0 text-xs font-semibold text-[#2563EB] hover:underline"
                >
                  View all →
                </Link>
              </div>

              {lecturesQuery.isLoading ? (
                <p className="text-sm text-[#6B7280]">Loading lectures...</p>
              ) : lectures.length === 0 ? (
                <p className="text-sm text-[#6B7280] border-t border-[#F3F4F6] pt-4">
                  No published lectures are available in your enrolled subjects yet.
                </p>
              ) : (
                <div className="divide-y divide-[#F3F4F6] border-t border-[#F3F4F6]">
                  {lectures.slice(0, 6).map((lecture) => (
                    <Link
                      key={lecture.id}
                      to={`/lectures/${lecture.id}`}
                      className="group flex items-center justify-between gap-4 py-3.5 px-1 hover:bg-[#F9FAFB] rounded-lg transition-colors"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EFF6FF] text-[#2563EB]">
                          <FileAudio className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#111827] group-hover:text-[#2563EB] truncate">
                            {lecture.title}
                          </div>
                          <div className="text-xs text-[#6B7280] mt-0.5 truncate">
                            {lecture.subjectCode} · {lecture.subjectTitle} ·{" "}
                            {lecture.ownerTeacherName}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="hidden sm:inline text-xs font-mono text-[#6B7280]">
                          {formatDuration(lecture.durationMs)}
                        </span>
                        <ArrowRight
                          className="h-4 w-4 text-[#9CA3AF] group-hover:text-[#2563EB] transition-colors"
                          aria-hidden="true"
                        />
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </article>
        </section>

        {/* Borderless 4-Column Quick Resources & Shortcuts Strip */}
        <section aria-labelledby="quick-resources-heading" className="pt-2">
          <h2
            id="quick-resources-heading"
            className="font-heading text-base font-bold text-[#111827] mb-5"
          >
            Quick Resources &amp; Shortcuts
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            <Link to="/lectures" className="group flex items-start gap-3 py-1 transition-colors">
              <FolderOpen
                className="h-5 w-5 shrink-0 text-[#6B7280] group-hover:text-[#111827] mt-0.5 transition-colors"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#111827] group-hover:text-[#2563EB] transition-colors">
                  Lecture Library
                </div>
                <p className="text-xs text-[#6B7280] mt-1 leading-relaxed">
                  Browse all published transcripts, audio, and study notes.
                </p>
              </div>
            </Link>

            <Link
              to={latestLecture ? `/lectures/${latestLecture.id}` : "/lectures"}
              className="group flex items-start gap-3 py-1 transition-colors"
            >
              <FileText
                className="h-5 w-5 shrink-0 text-[#6B7280] group-hover:text-[#111827] mt-0.5 transition-colors"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#111827] group-hover:text-[#2563EB] transition-colors">
                  Latest Study Notes
                </div>
                <p className="text-xs text-[#6B7280] mt-1 leading-relaxed">
                  {latestLecture
                    ? `Open "${latestLecture.title}" to read or export PDF/Markdown.`
                    : "Open published lectures to export Markdown or PDF."}
                </p>
              </div>
            </Link>

            <Link to="/lectures" className="group flex items-start gap-3 py-1 transition-colors">
              <BookOpen
                className="h-5 w-5 shrink-0 text-[#6B7280] group-hover:text-[#111827] mt-0.5 transition-colors"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#111827] group-hover:text-[#2563EB] transition-colors">
                  Enrolled Subjects
                </div>
                <p className="text-xs text-[#6B7280] mt-1 leading-relaxed">
                  {subjects.length} active subject{subjects.length === 1 ? "" : "s"} in your current
                  term.
                </p>
              </div>
            </Link>

            <Link to="/profile" className="group flex items-start gap-3 py-1 transition-colors">
              <Layers
                className="h-5 w-5 shrink-0 text-[#6B7280] group-hover:text-[#111827] mt-0.5 transition-colors"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#111827] group-hover:text-[#2563EB] transition-colors">
                  Profile &amp; Security
                </div>
                <p className="text-xs text-[#6B7280] mt-1 leading-relaxed">
                  Update your display name or rotate your account password.
                </p>
              </div>
            </Link>
          </div>
        </section>
      </div>
    );
  }

  let subtitle: string;
  let card1: CardConfig;
  let card2: CardConfig;
  let card3: CardConfig;

  if (user.role === "ADMIN") {
    subtitle = "Manage users, academic structure, AI providers, and platform health";
    card1 = {
      title: "Users & Academics",
      description: "Provision accounts and organize courses, semesters, and subjects.",
      checklist: [
        {
          id: "admin-session",
          title: "Administrator session active",
          description: `Signed in as admin (${user.email}).`,
          status: "completed",
          icon: UserCheck,
        },
        {
          id: "admin-academics",
          title: hasSubjects
            ? `${subjects.length} active subject${subjects.length === 1 ? "" : "s"} configured`
            : "Configure academic hierarchy",
          description: "Manage courses, semesters, subjects, and enrollments.",
          status: hasSubjects ? "completed" : "active",
          to: "/admin/academics",
          icon: BookOpen,
        },
        {
          id: "admin-users",
          title: "Provision teachers & students",
          description: "Create accounts, assign subjects, and manage access.",
          status: "active",
          to: "/admin/users",
          icon: Users,
        },
      ],
    };

    card2 = {
      title: "Processing & Providers",
      description: "Configure STT & LLM providers and monitor audio processing jobs.",
      checklist: [
        {
          id: "admin-providers",
          title: "Configure AI providers",
          description: "Manage STT, diarization, and notes models safely.",
          status: "active",
          to: "/admin/providers",
          icon: SlidersHorizontal,
        },
        {
          id: "admin-jobs",
          title: "Monitor processing jobs",
          description: "Inspect BullMQ runs, retries, and pipeline stages.",
          status: "active",
          to: "/admin/jobs",
          icon: Cpu,
        },
        {
          id: "admin-upload",
          title: hasLectures ? `${lectures.length} lecture(s) in system` : "Upload test lecture",
          description: "Upload audio or inspect existing lecture transcripts.",
          status: hasLectures ? "completed" : "active",
          to: hasLectures ? "/lectures" : "/lectures/new",
          icon: Upload,
        },
      ],
    };

    card3 = {
      title: "Health & Governance",
      description: "Verify service readiness, inspect audit logs, and manage retention.",
      checklist: [
        {
          id: "admin-health",
          title: "Check system health",
          description: "Monitor PostgreSQL, Redis, storage, and worker status.",
          status: "active",
          to: "/admin/health",
          icon: Activity,
        },
        {
          id: "admin-audit",
          title: "Inspect audit logs",
          description: "Review append-only authentication and content events.",
          status: "active",
          to: "/admin/audit-events",
          icon: FileText,
        },
        {
          id: "admin-recycle",
          title: "Manage recycle bin",
          description: "Restore or oversee soft-deleted lectures within 30 days.",
          status: "active",
          to: "/recycle-bin",
          icon: Trash2,
        },
      ],
    };
  } else {
    subtitle = "Upload lectures, review transcripts, and publish study notes";
    card1 = {
      title: "Teaching Subjects",
      description: "Your assigned courses and subjects for lecture uploads.",
      checklist: [
        {
          id: "teacher-session",
          title: "Teacher account active",
          description: `Signed in as teacher (${user.email}).`,
          status: "completed",
          icon: UserCheck,
        },
        {
          id: "teacher-subjects",
          title: hasSubjects
            ? `${subjects.length} assigned subject${subjects.length === 1 ? "" : "s"}`
            : "Waiting for subject assignment",
          description: hasSubjects
            ? `${subjects[0]?.subjectCode} · ${subjects[0]?.subjectTitle} is ready.`
            : "Ask an administrator to assign your teaching subjects.",
          status: hasSubjects ? "completed" : "upcoming",
          to: "/lectures",
          icon: BookOpen,
        },
        {
          id: "teacher-library",
          title: "Open lecture library",
          description: "Manage drafts, processing runs, and published lectures.",
          status: hasSubjects ? "active" : "upcoming",
          to: "/lectures",
          icon: GraduationCap,
        },
      ],
    };

    card2 = {
      title: "Audio & Transcripts",
      description: "Near-verbatim Hindi, English, and Hinglish transcripts with timestamps.",
      checklist: [
        {
          id: "teacher-upload",
          title: "Upload lecture audio",
          description: "Audio-only WAV, MP3, M4A, or OGG up to 2 hours.",
          status: hasLectures ? "completed" : "active",
          to: "/lectures/new",
          icon: Upload,
        },
        {
          id: "teacher-transcribe",
          title: "Speech-to-text transcription",
          description: "Automatic audio prep, chunking, and transcript generation.",
          status: hasCompletedLecture ? "completed" : hasLectures ? "active" : "upcoming",
          to: latestLecture ? `/lectures/${latestLecture.id}` : "/lectures",
          icon: Mic,
        },
        {
          id: "teacher-edit-transcript",
          title: "Review & refine transcript",
          description: "Rename speakers and edit segments with version history.",
          status: hasCompletedLecture ? "active" : "upcoming",
          to: latestLecture ? `/lectures/${latestLecture.id}` : undefined,
          icon: FileAudio,
        },
      ],
    };

    card3 = {
      title: "Study Notes & Publishing",
      description: "Review AI-grounded summaries, export guides, and publish to students.",
      checklist: [
        {
          id: "teacher-notes",
          title: "Review structured study notes",
          description: "Verify grounded overview, key points, definitions, and Q&A.",
          status: hasCompletedLecture ? "completed" : "active",
          to: latestLecture ? `/lectures/${latestLecture.id}` : "/lectures",
          icon: Sparkles,
        },
        {
          id: "teacher-publish",
          title: hasPublishedLecture
            ? "Published to student library"
            : "Publish lecture for students",
          description: hasPublishedLecture
            ? "Students can search, read notes, and export study guides."
            : "Explicitly publish reviewed notes when ready for students.",
          status: hasPublishedLecture ? "completed" : hasCompletedLecture ? "active" : "upcoming",
          to: latestLecture ? `/lectures/${latestLecture.id}` : "/lectures",
          icon: FileText,
        },
        {
          id: "teacher-share",
          title: "Share revocable read-only links",
          description: "Generate unguessable links for published lectures anytime.",
          status: hasPublishedLecture ? "active" : "upcoming",
          to: latestLecture ? `/lectures/${latestLecture.id}` : undefined,
          icon: Share2,
        },
      ],
    };
  }

  const quickResources = [
    {
      title: "Lecture Library",
      description: "Search transcripts, audio playback, and published study notes.",
      to: "/lectures",
      icon: FolderOpen,
    },
    ...(permissions.canUploadLectures
      ? [
          {
            title: "Upload Audio",
            description: "Submit a new audio lecture for transcription and notes.",
            to: "/lectures/new",
            icon: Upload,
          },
          {
            title: "Recycle Bin",
            description: "Restore soft-deleted lectures within the 30-day window.",
            to: "/recycle-bin",
            icon: Trash2,
          },
        ]
      : [
          {
            title: "Enrolled Subjects",
            description: `${subjects.length} active subject${subjects.length === 1 ? "" : "s"} in your current term.`,
            to: "/lectures",
            icon: BookOpen,
          },
          {
            title: "Study Notes",
            description: "Open published lectures to export Markdown or PDF.",
            to: latestLecture ? `/lectures/${latestLecture.id}` : "/lectures",
            icon: FileText,
          },
        ]),
    permissions.canConfigureProviders
      ? {
          title: "AI Providers",
          description: "Manage STT, diarization, and LLM note providers.",
          to: "/admin/providers",
          icon: SlidersHorizontal,
        }
      : {
          title: "Profile & Security",
          description: "Update your display name or rotate your account password.",
          to: "/profile",
          icon: Layers,
        },
  ];

  return (
    <div className="space-y-10">
      {/* Top Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-bold tracking-tight text-[#111827]">
            Welcome, {user.displayName}
          </h1>
          <p className="text-sm text-[#6B7280] mt-1">{subtitle}</p>
        </div>
        {subjects.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {subjects.slice(0, 3).map((subj) => (
              <span
                key={subj.subjectId}
                className="inline-flex items-center rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-0.5 text-xs font-medium text-[#374151]"
              >
                {subj.subjectCode} · {subj.subjectTitle}
              </span>
            ))}
          </div>
        ) : null}
      </div>

      {/* 3-Column Intercom-style Card Grid */}
      <section
        aria-label="Workspace overview"
        className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start"
      >
        {/* Card 1: Mint #ECFDF5 — Subject Tags Mini-UI */}
        <article className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] shadow-xs overflow-hidden flex flex-col">
          <div className="h-[140px] bg-[#ECFDF5] px-5 pt-4 flex items-end justify-center overflow-hidden">
            <div className="w-full rounded-t-xl border border-b-0 border-[#D1FAE5] bg-white px-4 py-3 shadow-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#047857]">
                  Active Subjects
                </span>
                <span className="rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-medium text-[#16A34A]">
                  {subjects.length > 0 ? `${subjects.length} active` : "Ready"}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(subjects.length > 0
                  ? subjects.slice(0, 3).map((s) => `${s.subjectCode} · ${s.subjectTitle}`)
                  : ["CS-301 · Systems", "BCA-123 · Algorithms", "AI-204 · ML"]
                ).map((label) => (
                  <span
                    key={label}
                    className="inline-flex items-center rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-1 text-[11px] font-medium text-[#111827] truncate max-w-full"
                  >
                    {label}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="p-6 space-y-4">
            <div>
              <h2 className="font-heading text-[17px] font-bold text-[#111827]">{card1.title}</h2>
              <p className="text-sm text-[#6B7280] mt-1 line-clamp-2">{card1.description}</p>
            </div>

            <div className="divide-y divide-[#F3F4F6] border-t border-[#F3F4F6]">
              {card1.checklist.map((item) => (
                <ChecklistRow key={item.id} item={item} />
              ))}
            </div>
          </div>
        </article>

        {/* Card 2: Sky Blue #EFF6FF — Audio Waveform & Transcript Mini-UI */}
        <article className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] shadow-xs overflow-hidden flex flex-col">
          <div className="h-[140px] bg-[#EFF6FF] px-5 pt-4 flex items-end justify-center overflow-hidden">
            <div className="w-full rounded-t-xl border border-b-0 border-[#DBEAFE] bg-white px-4 py-3 shadow-xs space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#2563EB]" />
                  <span className="text-[11px] font-semibold text-[#111827] truncate">
                    {latestLecture?.title ?? "lecture_audio.mp3"}
                  </span>
                </div>
                <span className="text-[10px] font-mono text-[#6B7280]">
                  {latestLecture?.durationMs
                    ? `${Math.floor(latestLecture.durationMs / 60000)
                        .toString()
                        .padStart(2, "0")}:${Math.floor((latestLecture.durationMs % 60000) / 1000)
                        .toString()
                        .padStart(2, "0")}`
                    : "04:10"}
                </span>
              </div>
              <div className="flex items-center gap-1 h-5" aria-hidden="true">
                {[35, 65, 90, 50, 80, 40, 95, 70, 55, 85, 45, 75, 60, 88, 52, 68, 42, 78].map(
                  (heightPct, idx) => (
                    <span
                      key={idx}
                      style={{ height: `${heightPct}%` }}
                      className={`flex-1 rounded-full ${
                        idx < 10 ? "bg-[#2563EB]" : "bg-[#DBEAFE]"
                      }`}
                    />
                  ),
                )}
              </div>
              <div className="text-[11px] text-[#6B7280] truncate">
                <span className="font-mono text-[#2563EB] mr-1.5">00:14</span>
                &ldquo;Aaj hum core concepts aur examples cover karenge...&rdquo;
              </div>
            </div>
          </div>

          <div className="p-6 space-y-4">
            <div>
              <h2 className="font-heading text-[17px] font-bold text-[#111827]">{card2.title}</h2>
              <p className="text-sm text-[#6B7280] mt-1 line-clamp-2">{card2.description}</p>
            </div>

            <div className="divide-y divide-[#F3F4F6] border-t border-[#F3F4F6]">
              {card2.checklist.map((item) => (
                <ChecklistRow key={item.id} item={item} />
              ))}
            </div>
          </div>
        </article>

        {/* Card 3: Warm Cream #FFFBEB — Study Notes Preview Mini-UI */}
        <article className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] shadow-xs overflow-hidden flex flex-col">
          <div className="h-[140px] bg-[#FFFBEB] px-5 pt-4 flex items-end justify-center overflow-hidden">
            <div className="w-full rounded-t-xl border border-b-0 border-[#FEF3C7] bg-white px-4 py-3 shadow-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#111827] truncate">
                  {latestLecture?.title ?? "Structured Study Notes"}
                </span>
                <span className="rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-medium text-[#16A34A]">
                  {latestLecture?.publicationStatus === "PUBLISHED" ? "Published" : "Grounded"}
                </span>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#D97706]" />
                  <div className="h-2 w-3/4 rounded-full bg-[#F3F4F6]" />
                </div>
                <div className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#D97706]" />
                  <div className="h-2 w-2/3 rounded-full bg-[#F3F4F6]" />
                </div>
                <div className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#D97706]" />
                  <div className="h-2 w-1/2 rounded-full bg-[#F3F4F6]" />
                </div>
              </div>
            </div>
          </div>

          <div className="p-6 space-y-4">
            <div>
              <h2 className="font-heading text-[17px] font-bold text-[#111827]">{card3.title}</h2>
              <p className="text-sm text-[#6B7280] mt-1 line-clamp-2">{card3.description}</p>
            </div>

            <div className="divide-y divide-[#F3F4F6] border-t border-[#F3F4F6]">
              {card3.checklist.map((item) => (
                <ChecklistRow key={item.id} item={item} />
              ))}
            </div>
          </div>
        </article>
      </section>

      {/* Borderless 4-Column Quick Resources & Shortcuts Strip */}
      <section aria-labelledby="quick-resources-heading" className="pt-2">
        <h2
          id="quick-resources-heading"
          className="font-heading text-base font-bold text-[#111827] mb-5"
        >
          Quick Resources &amp; Shortcuts
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {quickResources.map((res) => {
            const Icon = res.icon;
            return (
              <Link
                key={res.title}
                to={res.to}
                className="group flex items-start gap-3 py-1 transition-colors"
              >
                <Icon
                  className="h-5 w-5 shrink-0 text-[#6B7280] group-hover:text-[#111827] mt-0.5 transition-colors"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#111827] group-hover:text-[#2563EB] transition-colors">
                    {res.title}
                  </div>
                  <p className="text-xs text-[#6B7280] mt-1 leading-relaxed">{res.description}</p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
