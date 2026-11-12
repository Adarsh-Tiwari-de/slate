import type { PublicSharedLectureDto } from "@slate/contracts";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, FileText, Globe } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import type { ApiClientError } from "../lib/api-client";
import { fetchPublicSharedLecture } from "../lib/share-recycle-api";

function formatTimestampMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function SharedLecturePage() {
  const { token } = useParams<{ token: string }>();
  const [activeTab, setActiveTab] = useState<"notes" | "transcript">("notes");

  const sharedQuery = useQuery<PublicSharedLectureDto, ApiClientError>({
    queryKey: ["shared-lecture", token ?? ""],
    queryFn: () => fetchPublicSharedLecture(token!),
    enabled: Boolean(token),
    retry: false,
  });

  if (sharedQuery.isLoading) {
    return (
      <div className="min-h-screen bg-bg text-text flex items-center justify-center p-6">
        <p className="text-sm text-text-muted">Loading shared Slate lecture...</p>
      </div>
    );
  }

  if (sharedQuery.isError || !sharedQuery.data) {
    return (
      <div className="min-h-screen bg-bg text-text flex items-center justify-center p-6">
        <div
          role="alert"
          className="max-w-md w-full rounded-xl border border-danger/30 bg-surface p-6 shadow-sm space-y-3 text-center"
        >
          <Globe className="w-8 h-8 text-danger mx-auto" aria-hidden="true" />
          <h1 className="text-lg font-semibold">Shared Lecture Unavailable</h1>
          <p className="text-sm text-text-muted">
            This shared lecture link is invalid, has been revoked, expired, or the lecture is no
            longer published.
          </p>
          <div className="pt-2">
            <Link
              to="/login"
              className="inline-flex items-center rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-fg hover:opacity-90"
            >
              Sign in to Slate
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const { lecture, transcript, notes } = sharedQuery.data;
  const speakerById = new Map((transcript?.speakers ?? []).map((s) => [s.id, s]));

  return (
    <div className="min-h-screen bg-bg text-text">
      <header className="border-b border-border bg-surface">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-primary">
              Slate · Public Shared View
            </span>
            <h1 className="text-xl font-semibold tracking-tight mt-0.5">{lecture.title}</h1>
            <p className="text-xs text-text-muted mt-0.5">
              {lecture.courseCode} ({lecture.courseTitle}) · {lecture.semesterName} ·{" "}
              {lecture.subjectCode} ({lecture.subjectTitle}) · Instructor:{" "}
              {lecture.ownerTeacherName}
            </p>
          </div>
          <Link
            to="/login"
            className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-surface-elevated"
          >
            Institution Sign In
          </Link>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {lecture.description && (
          <p className="rounded-xl border border-border bg-surface px-4 py-3 text-sm text-text-muted">
            {lecture.description}
          </p>
        )}

        <div role="tablist" aria-label="Shared lecture sections" className="flex gap-2">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "notes"}
            onClick={() => setActiveTab("notes")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium border ${
              activeTab === "notes"
                ? "bg-primary text-primary-fg border-primary"
                : "bg-surface text-text border-border hover:bg-surface-elevated"
            }`}
          >
            <BookOpen className="w-4 h-4" aria-hidden="true" />
            Structured Notes
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "transcript"}
            onClick={() => setActiveTab("transcript")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium border ${
              activeTab === "transcript"
                ? "bg-primary text-primary-fg border-primary"
                : "bg-surface text-text border-border hover:bg-surface-elevated"
            }`}
          >
            <FileText className="w-4 h-4" aria-hidden="true" />
            Transcript
          </button>
        </div>

        {activeTab === "notes" ? (
          notes ? (
            <article className="rounded-xl border border-border bg-surface p-6 shadow-sm space-y-6">
              <div>
                <h2 className="text-lg font-semibold">{notes.content.title}</h2>
                <p className="text-sm text-text-muted mt-1">{notes.content.overview}</p>
              </div>

              {notes.content.learningObjectives.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold mb-2">Learning Objectives</h3>
                  <ul className="list-disc pl-5 text-sm space-y-1">
                    {notes.content.learningObjectives.map((obj, idx) => (
                      <li key={idx}>{obj}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="space-y-4">
                {notes.content.sections.map((section, idx) => (
                  <section
                    key={idx}
                    className="rounded-lg border border-border bg-bg/50 p-4 space-y-2"
                  >
                    <h3 className="text-base font-semibold">{section.heading}</h3>
                    <p className="text-sm text-text-muted">{section.summary}</p>
                    {section.keyPoints.length > 0 && (
                      <ul className="list-disc pl-5 text-sm space-y-1">
                        {section.keyPoints.map((kp, kIdx) => (
                          <li key={kIdx}>{kp}</li>
                        ))}
                      </ul>
                    )}
                    {section.definitions.length > 0 && (
                      <dl className="space-y-1 text-sm pt-1">
                        {section.definitions.map((def, dIdx) => (
                          <div key={dIdx}>
                            <dt className="font-semibold inline">{def.term}: </dt>
                            <dd className="inline text-text-muted">{def.definition}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {section.examples.length > 0 && (
                      <div className="text-sm pt-1">
                        <span className="font-semibold">Examples: </span>
                        <span className="text-text-muted">{section.examples.join("; ")}</span>
                      </div>
                    )}
                  </section>
                ))}
              </div>

              {notes.content.importantTerms.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold mb-2">Important Terms</h3>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                    {notes.content.importantTerms.map((item, idx) => (
                      <div key={idx} className="rounded-lg border border-border p-3">
                        <dt className="font-semibold">{item.term}</dt>
                        <dd className="text-text-muted mt-0.5">{item.explanation}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              {notes.content.recap.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold mb-2">Recap</h3>
                  <ul className="list-disc pl-5 text-sm space-y-1">
                    {notes.content.recap.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {notes.content.questionsForRevision.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold mb-2">Revision Questions</h3>
                  <ol className="list-decimal pl-5 text-sm space-y-1">
                    {notes.content.questionsForRevision.map((q, idx) => (
                      <li key={idx}>{q}</li>
                    ))}
                  </ol>
                </div>
              )}
            </article>
          ) : (
            <div className="rounded-xl border border-border bg-surface p-6 text-sm text-text-muted">
              Structured notes are not available for this lecture yet.
            </div>
          )
        ) : transcript ? (
          <section className="rounded-xl border border-border bg-surface p-6 shadow-sm space-y-3">
            <h2 className="text-base font-semibold">Transcript</h2>
            <div className="divide-y divide-border">
              {transcript.segments.map((seg) => {
                const speaker = seg.speakerId ? speakerById.get(seg.speakerId) : null;
                return (
                  <div key={seg.id} className="py-3 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
                      <span className="font-mono bg-surface-elevated px-2 py-0.5 rounded">
                        {formatTimestampMs(seg.startMs)}
                      </span>
                      <span className="font-medium text-text">
                        {speaker?.displayLabel ?? "Speaker"}
                      </span>
                      {seg.languageCode && <span>· {seg.languageCode}</span>}
                    </div>
                    <p className="text-sm leading-relaxed">{seg.text}</p>
                  </div>
                );
              })}
            </div>
          </section>
        ) : (
          <div className="rounded-xl border border-border bg-surface p-6 text-sm text-text-muted">
            Transcript is not available for this lecture.
          </div>
        )}
      </main>
    </div>
  );
}
