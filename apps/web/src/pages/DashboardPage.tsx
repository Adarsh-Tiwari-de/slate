import type { LectureSummaryDto, ScopedSubjectDto } from "@slate/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest, type ApiClientError } from "../lib/api-client";
import { useAuth } from "../lib/use-auth";

export function DashboardPage() {
  const { session } = useAuth();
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
  const recentLectures = Array.isArray(lecturesQuery.data?.items)
    ? lecturesQuery.data.items.slice(0, 6)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Welcome, {user.displayName}</h1>
          <p className="text-sm text-text-muted mt-1">
            Signed in as <span className="font-medium text-text">{user.role}</span> ({user.email})
          </p>
        </div>
        <StatusBadge tone="success">Session active</StatusBadge>
      </div>

      <section
        aria-labelledby="role-scope-heading"
        className="rounded-xl border border-border bg-surface p-5 shadow-sm"
      >
        <h2 id="role-scope-heading" className="text-base font-semibold mb-3">
          Your Slate capabilities
        </h2>
        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
          <div className="rounded-lg border border-border bg-surface-elevated p-3">
            <dt className="text-text-muted">Administration</dt>
            <dd className="font-medium mt-0.5">
              {permissions.canAccessAdmin ? "Enabled (Admin)" : "Not permitted"}
            </dd>
          </div>
          <div className="rounded-lg border border-border bg-surface-elevated p-3">
            <dt className="text-text-muted">Lecture Upload</dt>
            <dd className="font-medium mt-0.5">
              {permissions.canUploadLectures
                ? "Permitted — audio-only upload ready"
                : "Not permitted for Student role"}
            </dd>
          </div>
          <div className="rounded-lg border border-border bg-surface-elevated p-3">
            <dt className="text-text-muted">Audit &amp; Health Monitoring</dt>
            <dd className="font-medium mt-0.5">
              {permissions.canViewAuditLogs ? "Enabled (Admin)" : "Not permitted"}
            </dd>
          </div>
        </dl>
      </section>

      {user.role === "ADMIN" ? (
        <section
          aria-labelledby="admin-quick-links"
          className="rounded-xl border border-border bg-surface p-5 shadow-sm space-y-3"
        >
          <h2 id="admin-quick-links" className="text-base font-semibold">
            Administrative operations
          </h2>
          <p className="text-sm text-text-muted">
            Provision teacher and student accounts, configure the academic hierarchy, and monitor
            health and append-only audit events.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/admin/users"
              className="rounded-md bg-primary px-3.5 py-2 text-sm font-medium text-primary-fg hover:bg-primary-hover"
            >
              Manage Users
            </Link>
            <Link
              to="/admin/academics"
              className="rounded-md border border-border bg-surface px-3.5 py-2 text-sm font-medium text-text hover:bg-surface-elevated"
            >
              Manage Academics
            </Link>
            <Link
              to="/admin/health"
              className="rounded-md border border-border bg-surface px-3.5 py-2 text-sm font-medium text-text hover:bg-surface-elevated"
            >
              View System Health
            </Link>
            <Link
              to="/admin/audit-events"
              className="rounded-md border border-border bg-surface px-3.5 py-2 text-sm font-medium text-text hover:bg-surface-elevated"
            >
              Inspect Audit Logs
            </Link>
          </div>
        </section>
      ) : null}

      <section
        aria-labelledby="my-subjects-heading"
        className="rounded-xl border border-border bg-surface p-5 shadow-sm space-y-3"
      >
        <h2 id="my-subjects-heading" className="text-base font-semibold">
          {user.role === "TEACHER"
            ? "Assigned teaching subjects"
            : user.role === "STUDENT"
              ? "Enrolled subjects"
              : "Active subjects"}
        </h2>

        {subjectsQuery.isLoading ? (
          <p className="text-sm text-text-muted">Loading subjects...</p>
        ) : subjects.length === 0 ? (
          <p className="text-sm text-text-muted">
            {user.role === "TEACHER"
              ? "No subjects are assigned to your account yet. Ask an administrator to assign your subjects."
              : user.role === "STUDENT"
                ? "You are not enrolled in any active subjects yet."
                : "No active subjects configured yet."}
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {subjects.map((subj) => (
              <article
                key={subj.subjectId}
                className="rounded-lg border border-border bg-surface-elevated p-4 space-y-1"
              >
                <div className="text-xs font-mono text-text-muted">
                  {subj.courseCode} · {subj.semesterCode} · {subj.subjectCode}
                </div>
                <h3 className="text-sm font-semibold text-text">{subj.subjectTitle}</h3>
                <p className="text-xs text-text-muted">
                  {subj.courseTitle} — {subj.semesterName}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>

      <section
        aria-labelledby="recent-lectures-heading"
        className="rounded-xl border border-border bg-surface p-5 shadow-sm space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="recent-lectures-heading" className="text-base font-semibold">
            {user.role === "STUDENT" ? "Published lecture library" : "Recent lectures"}
          </h2>
          <Link to="/lectures" className="text-xs font-medium text-primary hover:underline">
            Open full library →
          </Link>
        </div>

        {recentLectures.length === 0 ? (
          <p className="text-sm text-text-muted">
            {user.role === "STUDENT"
              ? "No published lectures are available in your enrolled subjects yet."
              : "No lectures uploaded yet."}
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {recentLectures.map((lecture) => (
              <Link
                key={lecture.id}
                to={`/lectures/${lecture.id}`}
                className="block rounded-lg border border-border bg-surface-elevated p-4 space-y-1.5 hover:border-primary/50 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-text-muted">{lecture.subjectCode}</span>
                  <StatusBadge
                    tone={lecture.publicationStatus === "PUBLISHED" ? "success" : "neutral"}
                  >
                    {lecture.publicationStatus}
                  </StatusBadge>
                </div>
                <h3 className="text-sm font-semibold text-text line-clamp-1">{lecture.title}</h3>
                <p className="text-xs text-text-muted">
                  {lecture.subjectTitle} · {lecture.ownerTeacherName}
                </p>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
