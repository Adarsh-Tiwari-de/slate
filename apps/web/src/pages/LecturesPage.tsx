import type { LectureSummaryDto, ScopedSubjectDto } from "@slate/contracts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest, type ApiClientError } from "../lib/api-client";
import { useAuth } from "../lib/use-auth";

function formatDurationMs(durationMs: number | null): string {
  if (durationMs === null) return "Pending";
  const totalSec = Math.round(durationMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function LecturesPage() {
  const { session } = useAuth();
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(() => searchParams.get("q") ?? "");
  const [selectedSubjectId, setSelectedSubjectId] = useState(
    () => searchParams.get("subjectId") ?? "",
  );
  const [publicationFilter, setPublicationFilter] = useState("");

  const subjectsQuery = useQuery<{ items: ScopedSubjectDto[] }, ApiClientError>({
    queryKey: ["academics", "my-subjects", session?.user.id ?? ""],
    queryFn: ({ signal }) =>
      apiRequest<{ items: ScopedSubjectDto[] }>("/api/v1/academics/my-subjects", { signal }),
    enabled: Boolean(session),
    retry: false,
  });

  const lecturesQuery = useQuery<{ items: LectureSummaryDto[] }, ApiClientError>({
    queryKey: ["lectures", search, selectedSubjectId, publicationFilter],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (search.trim()) params.set("q", search.trim());
      if (selectedSubjectId) params.set("subjectId", selectedSubjectId);
      if (publicationFilter && session?.user.role !== "STUDENT") {
        params.set("publicationStatus", publicationFilter);
      }
      const qs = params.toString();
      return apiRequest<{ items: LectureSummaryDto[] }>(`/api/v1/lectures${qs ? `?${qs}` : ""}`, {
        signal,
      });
    },
    retry: false,
  });

  if (!session) return null;
  const canUpload = session.permissions.canUploadLectures;
  const isStudent = session.user.role === "STUDENT";
  const items = lecturesQuery.data?.items ?? [];
  const subjects = Array.isArray(subjectsQuery.data?.items) ? subjectsQuery.data.items : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {isStudent ? "Study Library" : "Lectures"}
          </h1>
          <p className="text-sm text-text-muted mt-1">
            {isStudent
              ? "Published lecture transcripts and structured study notes for your active enrollments."
              : "Manage uploaded lecture recordings, processing state, and student publication."}
          </p>
        </div>

        {canUpload ? (
          <Link
            to="/lectures/new"
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-fg hover:bg-primary-hover"
          >
            Upload Lecture
          </Link>
        ) : null}
      </div>

      <div className="rounded-xl border border-border bg-surface p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className={isStudent ? "md:col-span-2" : ""}>
          <label
            htmlFor="lecture-search"
            className="block text-xs font-medium text-text-muted mb-1"
          >
            Search lectures, transcripts & notes
          </label>
          <input
            id="lecture-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Hindi, Hinglish, or English keywords..."
            className="w-full rounded-md border border-border bg-surface px-3 py-1.5 text-sm"
          />
        </div>

        <div>
          <label
            htmlFor="lecture-subject"
            className="block text-xs font-medium text-text-muted mb-1"
          >
            Subject filter
          </label>
          <select
            id="lecture-subject"
            value={selectedSubjectId}
            onChange={(e) => setSelectedSubjectId(e.target.value)}
            className="w-full rounded-md border border-border bg-surface px-3 py-1.5 text-sm"
          >
            <option value="">All authorized subjects</option>
            {subjects.map((subj) => (
              <option key={subj.subjectId} value={subj.subjectId}>
                {subj.subjectCode} · {subj.subjectTitle}
              </option>
            ))}
          </select>
        </div>

        {!isStudent && (
          <div>
            <label
              htmlFor="lecture-pub-status"
              className="block text-xs font-medium text-text-muted mb-1"
            >
              Publication status
            </label>
            <select
              id="lecture-pub-status"
              value={publicationFilter}
              onChange={(e) => setPublicationFilter(e.target.value)}
              className="w-full rounded-md border border-border bg-surface px-3 py-1.5 text-sm"
            >
              <option value="">All active (Draft / Published / Unpublished)</option>
              <option value="DRAFT">Draft</option>
              <option value="PUBLISHED">Published</option>
              <option value="UNPUBLISHED">Unpublished</option>
            </select>
          </div>
        )}
      </div>

      {lecturesQuery.isLoading ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-sm text-text-muted">
          Loading lectures...
        </div>
      ) : lecturesQuery.isError ? (
        <div
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger-bg p-5 text-sm text-danger"
        >
          {lecturesQuery.error.message}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface p-8 text-center space-y-2">
          <p className="text-sm font-medium text-text">No lectures available yet.</p>
          <p className="text-xs text-text-muted">
            {canUpload
              ? "Upload an audio-only lecture recording to begin."
              : "Published lectures in your enrolled subjects will appear here once reviewed and released by your teacher."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {items.map((lecture) => (
            <Link
              key={lecture.id}
              to={`/lectures/${lecture.id}`}
              className="block rounded-xl border border-border bg-surface p-5 shadow-sm hover:border-primary/50 transition-colors"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-mono text-text-muted">
                    {lecture.courseCode} · {lecture.semesterCode} · {lecture.subjectCode}
                  </div>
                  <h2 className="text-base font-semibold text-text">{lecture.title}</h2>
                  <p className="text-xs text-text-muted">
                    {lecture.subjectTitle} · Teacher: {lecture.ownerTeacherName} · Duration:{" "}
                    {formatDurationMs(lecture.durationMs)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <StatusBadge
                    tone={lecture.publicationStatus === "PUBLISHED" ? "success" : "neutral"}
                  >
                    {lecture.publicationStatus}
                  </StatusBadge>
                  <StatusBadge
                    tone={
                      lecture.processingStatus === "FAILED"
                        ? "danger"
                        : lecture.processingStatus === "COMPLETED" ||
                            lecture.processingStatus === "REVIEW_REQUIRED"
                          ? "success"
                          : "info"
                    }
                  >
                    {lecture.processingStatus}
                  </StatusBadge>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
