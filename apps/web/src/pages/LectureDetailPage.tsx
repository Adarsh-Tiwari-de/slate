import {
  ProcessingProgressEventSchema,
  type LectureDetailDto,
  type LectureProcessingStateDto,
  type LectureProcessingStatus,
} from "@slate/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Eye, EyeOff, Globe, RefreshCw, Square, Trash2, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { NotesWorkspace } from "../components/NotesWorkspace";
import { ShareLinksPanel } from "../components/ShareLinksPanel";
import { StatusBadge } from "../components/StatusBadge";
import { TranscriptWorkspace } from "../components/TranscriptWorkspace";
import { apiRequest, type ApiClientError } from "../lib/api-client";
import {
  getLectureAudioUrl,
  getNotesExportUrl,
  getTranscriptExportUrl,
  publishLecture,
  unpublishLecture,
} from "../lib/lectures-api";
import { trashLecture } from "../lib/share-recycle-api";

const ACTIVE_PROCESSING_STAGES: readonly LectureProcessingStatus[] = [
  "QUEUED",
  "PREPROCESSING",
  "TRANSCRIBING",
  "DIARIZING",
  "GENERATING_NOTES",
];

const PIPELINE_STEPS: readonly { stage: LectureProcessingStatus; label: string }[] = [
  { stage: "QUEUED", label: "Queued" },
  { stage: "PREPROCESSING", label: "Audio preparation" },
  { stage: "TRANSCRIBING", label: "Speech transcription" },
  { stage: "DIARIZING", label: "Speaker attribution" },
  { stage: "GENERATING_NOTES", label: "Structured notes" },
  { stage: "REVIEW_REQUIRED", label: "Ready for review" },
];

function isProcessingActive(status: LectureProcessingStatus | undefined): boolean {
  return Boolean(status && ACTIVE_PROCESSING_STAGES.includes(status));
}

function processingTone(
  status: LectureProcessingStatus,
): "info" | "success" | "danger" | "warning" | "neutral" {
  if (status === "REVIEW_REQUIRED" || status === "COMPLETED") return "success";
  if (status === "FAILED") return "danger";
  if (status === "CANCELLED") return "warning";
  return "info";
}

export function LectureDetailPage() {
  const { lectureId } = useParams<{ lectureId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [sseDisconnected, setSseDisconnected] = useState(false);
  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState<"transcript" | "notes">(
    "transcript",
  );
  const [previewAsStudent, setPreviewAsStudent] = useState(false);
  const [publicationFeedback, setPublicationFeedback] = useState<string | null>(null);
  const [confirmTrash, setConfirmTrash] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const detailQuery = useQuery<LectureDetailDto, ApiClientError>({
    queryKey: ["lectures", lectureId ?? ""],
    queryFn: ({ signal }) =>
      apiRequest<LectureDetailDto>(`/api/v1/lectures/${lectureId}`, { signal }),
    enabled: Boolean(lectureId),
    retry: false,
  });

  const processingQuery = useQuery<LectureProcessingStateDto, ApiClientError>({
    queryKey: ["lectures", lectureId ?? "", "processing"],
    queryFn: ({ signal }) =>
      apiRequest<LectureProcessingStateDto>(`/api/v1/lectures/${lectureId}/processing`, { signal }),
    enabled: Boolean(lectureId) && detailQuery.isSuccess,
    retry: false,
    refetchInterval: (query) => {
      const currentStatus =
        query.state.data?.processingStatus ?? detailQuery.data?.processingStatus;
      if (
        isProcessingActive(currentStatus) &&
        (sseDisconnected || typeof EventSource === "undefined")
      ) {
        return 3000;
      }
      return false;
    },
  });

  const currentProcessingStatus =
    processingQuery.data?.processingStatus ?? detailQuery.data?.processingStatus;
  const active = isProcessingActive(currentProcessingStatus);

  useEffect(() => {
    if (!lectureId || !active || typeof EventSource === "undefined") {
      return;
    }

    const source = new EventSource(`/api/v1/lectures/${lectureId}/events`, {
      withCredentials: true,
    });

    const handleProcessingEvent = (event: MessageEvent<string>) => {
      try {
        const parsed = ProcessingProgressEventSchema.safeParse(JSON.parse(event.data));
        if (!parsed.success) {
          return;
        }
        const live = parsed.data;
        setSseDisconnected(false);

        queryClient.setQueryData<LectureDetailDto>(["lectures", lectureId], (prev) =>
          prev
            ? {
                ...prev,
                processingStatus: live.processingStatus,
                updatedAt: live.timestamp,
              }
            : prev,
        );

        queryClient.setQueryData<LectureProcessingStateDto>(
          ["lectures", lectureId, "processing"],
          (prev) => {
            if (!prev) {
              return prev;
            }
            const updatedRuns = prev.runs.map((run) =>
              run.id === live.runId
                ? {
                    ...run,
                    status: live.runStatus,
                    currentStage: live.currentStage,
                    progressPercent: live.progressPercent,
                    stageMessage: live.stageMessage,
                    attemptCount: live.attemptCount,
                    errorCode: live.errorCode,
                    safeErrorMessage: live.safeErrorMessage,
                    updatedAt: live.timestamp,
                  }
                : run,
            );
            return {
              ...prev,
              processingStatus: live.processingStatus,
              latestRun: updatedRuns[0] ?? prev.latestRun,
              runs: updatedRuns,
            };
          },
        );

        if (!isProcessingActive(live.processingStatus)) {
          void queryClient.invalidateQueries({ queryKey: ["lectures", lectureId, "processing"] });
          void queryClient.invalidateQueries({ queryKey: ["lectures", lectureId, "transcript"] });
          void queryClient.invalidateQueries({ queryKey: ["lectures", lectureId, "notes"] });
          void queryClient.invalidateQueries({ queryKey: ["lectures", lectureId] });
          void queryClient.invalidateQueries({ queryKey: ["notifications"] });
        }
      } catch {
        // Ignore malformed SSE payloads
      }
    };

    source.addEventListener("processing", handleProcessingEvent);
    source.onerror = () => {
      setSseDisconnected(true);
    };

    return () => {
      source.removeEventListener("processing", handleProcessingEvent);
      source.close();
    };
  }, [lectureId, active, queryClient]);

  const retryMutation = useMutation<LectureProcessingStateDto, ApiClientError>({
    mutationFn: () =>
      apiRequest<LectureProcessingStateDto>(`/api/v1/lectures/${lectureId}/retry`, {
        method: "POST",
        body: {},
      }),
    onSuccess: (nextState) => {
      setSseDisconnected(false);
      queryClient.setQueryData(["lectures", lectureId ?? "", "processing"], nextState);
      void queryClient.invalidateQueries({ queryKey: ["lectures", lectureId ?? ""] });
    },
  });

  const cancelMutation = useMutation<LectureProcessingStateDto, ApiClientError>({
    mutationFn: () =>
      apiRequest<LectureProcessingStateDto>(`/api/v1/lectures/${lectureId}/processing/cancel`, {
        method: "POST",
        body: {},
      }),
    onSuccess: (nextState) => {
      queryClient.setQueryData(["lectures", lectureId ?? "", "processing"], nextState);
      void queryClient.invalidateQueries({ queryKey: ["lectures", lectureId ?? ""] });
    },
  });

  const publishMutation = useMutation<LectureDetailDto, ApiClientError>({
    mutationFn: () => publishLecture(lectureId!),
    onSuccess: async (updated) => {
      queryClient.setQueryData(["lectures", lectureId ?? ""], updated);
      setPreviewAsStudent(false);
      setPublicationFeedback(
        "Lecture published. Enrolled students can now read the transcript, notes, and exports.",
      );
      await queryClient.invalidateQueries({ queryKey: ["lectures"] });
    },
  });

  const unpublishMutation = useMutation<LectureDetailDto, ApiClientError>({
    mutationFn: () => unpublishLecture(lectureId!),
    onSuccess: async (updated) => {
      queryClient.setQueryData(["lectures", lectureId ?? ""], updated);
      setPublicationFeedback(
        "Lecture unpublished. Student access and shared views have been revoked immediately.",
      );
      await queryClient.invalidateQueries({ queryKey: ["lectures"] });
    },
  });

  const trashMutation = useMutation<void, ApiClientError>({
    mutationFn: () => trashLecture(lectureId!),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["lectures"] }),
        queryClient.invalidateQueries({ queryKey: ["recycle-bin"] }),
      ]);
      navigate("/lectures");
    },
  });

  if (detailQuery.isLoading) {
    return (
      <div className="rounded-xl border border-border bg-surface p-6 text-sm text-text-muted">
        Loading lecture details...
      </div>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-danger/30 bg-danger-bg p-5 text-sm text-danger space-y-2"
      >
        <p>{detailQuery.error?.message ?? "Lecture not found."}</p>
        <Link to="/lectures" className="underline text-xs">
          Back to lectures
        </Link>
      </div>
    );
  }

  const lecture = detailQuery.data;
  const displayProcessingStatus = currentProcessingStatus ?? lecture.processingStatus;
  const latestRun = processingQuery.data?.latestRun ?? null;
  const durationSec = lecture.durationMs ? Math.round(lecture.durationMs / 1000) : null;
  const currentStepIdx = PIPELINE_STEPS.findIndex((s) => s.stage === displayProcessingStatus);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link to="/lectures" className="text-xs text-text-muted hover:underline">
            ← Back to Lectures
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">{lecture.title}</h1>
          <p className="text-sm text-text-muted">
            {lecture.courseCode} ({lecture.courseTitle}) · {lecture.semesterName} ·{" "}
            {lecture.subjectCode} ({lecture.subjectTitle})
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <StatusBadge tone={lecture.publicationStatus === "PUBLISHED" ? "success" : "neutral"}>
            {lecture.publicationStatus}
          </StatusBadge>
          <StatusBadge tone={processingTone(displayProcessingStatus)}>
            {displayProcessingStatus}
          </StatusBadge>
        </div>
      </div>

      {lecture.permissions.canEditContent && (
        <section className="rounded-xl border border-border bg-surface p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Student Publication & Preview</h2>
              <p className="text-xs text-text-muted mt-0.5">
                {lecture.publicationStatus === "PUBLISHED"
                  ? "This lecture is live for enrolled students."
                  : lecture.permissions.canPublish
                    ? "Reviewed and ready to publish for enrolled students."
                    : "Finish audio processing before publishing to students."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setPreviewAsStudent((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-surface-elevated"
              >
                {previewAsStudent ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                    Exit Student Preview
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    Preview as Student
                  </>
                )}
              </button>

              {lecture.publicationStatus === "PUBLISHED" ? (
                <button
                  type="button"
                  disabled={unpublishMutation.isPending}
                  onClick={() => {
                    setPublicationFeedback(null);
                    unpublishMutation.mutate();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-warning/50 bg-warning-bg px-3.5 py-1.5 text-xs font-medium text-warning hover:opacity-90 disabled:opacity-60"
                >
                  {unpublishMutation.isPending ? "Unpublishing..." : "Unpublish Lecture"}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!lecture.permissions.canPublish || publishMutation.isPending}
                  onClick={() => {
                    setPublicationFeedback(null);
                    publishMutation.mutate();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-fg hover:opacity-90 disabled:opacity-50"
                >
                  <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                  {publishMutation.isPending ? "Publishing..." : "Publish Lecture"}
                </button>
              )}

              {lecture.permissions.canTrash && !confirmTrash && (
                <button
                  type="button"
                  onClick={() => setConfirmTrash(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-danger/40 bg-danger-bg px-3 py-1.5 text-xs font-medium text-danger hover:opacity-90"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Move to Recycle Bin
                </button>
              )}
            </div>
          </div>

          {confirmTrash && (
            <div className="rounded-lg border border-danger/40 bg-danger-bg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-danger">
              <span>
                Move this lecture to the recycle bin? Student access and public share links pause
                immediately; recoverable for 30 days.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={trashMutation.isPending}
                  onClick={() => trashMutation.mutate()}
                  className="rounded-md bg-danger px-3 py-1 font-medium text-white hover:opacity-90 disabled:opacity-50"
                >
                  {trashMutation.isPending ? "Moving..." : "Confirm Move to Recycle Bin"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmTrash(false)}
                  className="rounded-md border border-border bg-surface px-2.5 py-1 text-text hover:bg-surface-elevated"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {trashMutation.isError && (
            <div
              role="alert"
              className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger"
            >
              {trashMutation.error.message}
            </div>
          )}

          {previewAsStudent && (
            <div
              role="status"
              className="rounded-lg border border-warning/40 bg-warning-bg px-3.5 py-2 text-xs text-warning"
            >
              Student Preview Mode — read-only study view shown. Unpublished changes are hidden from
              students until you publish.
            </div>
          )}

          {(publishMutation.isError || unpublishMutation.isError) && (
            <div
              role="alert"
              className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger"
            >
              {publishMutation.error?.message ?? unpublishMutation.error?.message}
            </div>
          )}

          {publicationFeedback && (
            <div className="rounded-lg border border-success/30 bg-success-bg px-3 py-2 text-xs text-success">
              {publicationFeedback}
            </div>
          )}
        </section>
      )}

      {lecture.permissions.canTrash && (
        <ShareLinksPanel
          lectureId={lecture.id}
          isPublished={lecture.publicationStatus === "PUBLISHED"}
        />
      )}

      {(displayProcessingStatus === "REVIEW_REQUIRED" ||
        displayProcessingStatus === "COMPLETED") && (
        <section className="rounded-xl border border-border bg-surface p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Download className="w-4 h-4 text-text-muted" aria-hidden="true" />
              <span className="text-sm font-semibold">Study Downloads</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-text-muted">Transcript:</span>
              <a
                href={getTranscriptExportUrl(lecture.id, "txt")}
                download
                className="rounded-md border border-border px-2.5 py-1 font-medium hover:bg-surface-elevated"
              >
                TXT
              </a>
              <a
                href={getTranscriptExportUrl(lecture.id, "docx")}
                download
                className="rounded-md border border-border px-2.5 py-1 font-medium hover:bg-surface-elevated"
              >
                DOCX
              </a>
              <a
                href={getTranscriptExportUrl(lecture.id, "pdf")}
                download
                className="rounded-md border border-border px-2.5 py-1 font-medium hover:bg-surface-elevated"
              >
                PDF
              </a>
              <span className="text-text-muted ml-2">Notes:</span>
              <a
                href={getNotesExportUrl(lecture.id, "md")}
                download
                className="rounded-md border border-border px-2.5 py-1 font-medium hover:bg-surface-elevated"
              >
                Markdown
              </a>
              <a
                href={getNotesExportUrl(lecture.id, "docx")}
                download
                className="rounded-md border border-border px-2.5 py-1 font-medium hover:bg-surface-elevated"
              >
                DOCX
              </a>
              <a
                href={getNotesExportUrl(lecture.id, "pdf")}
                download
                className="rounded-md border border-border px-2.5 py-1 font-medium hover:bg-surface-elevated"
              >
                PDF
              </a>
            </div>
          </div>

          {lecture.permissions.canStreamAudio && lecture.assets.length > 0 && (
            <div className="pt-2 border-t border-border flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-text-muted">
                <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                Audio playback (click transcript timestamps to seek)
              </span>
              <audio
                ref={audioRef}
                controls
                preload="metadata"
                src={getLectureAudioUrl(lecture.id)}
                className="h-9 flex-1 min-w-[240px]"
              />
            </div>
          )}
        </section>
      )}

      <section className="rounded-xl border border-border bg-surface p-5 shadow-sm grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
        <div>
          <div className="text-xs text-text-muted">Instructor</div>
          <div className="font-medium mt-0.5">{lecture.ownerTeacherName}</div>
        </div>
        <div>
          <div className="text-xs text-text-muted">Spoken language hint</div>
          <div className="font-medium mt-0.5">{lecture.languageHint}</div>
        </div>
        <div>
          <div className="text-xs text-text-muted">Verified audio duration</div>
          <div className="font-medium mt-0.5">
            {durationSec !== null ? `${durationSec} seconds` : "Pending"}
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Processing status</h2>
            <p className="text-xs text-text-muted mt-0.5">
              {latestRun?.stageMessage ??
                (displayProcessingStatus === "REVIEW_REQUIRED"
                  ? "Processing complete — awaiting teacher review before publication."
                  : "Asynchronous pipeline stages")}
            </p>
          </div>

          {lecture.permissions.canEditContent && (
            <div className="flex flex-wrap gap-2">
              {active && (
                <button
                  type="button"
                  disabled={cancelMutation.isPending}
                  onClick={() => cancelMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-bg disabled:opacity-60"
                >
                  <Square className="w-3.5 h-3.5" aria-hidden="true" />
                  Cancel processing
                </button>
              )}

              {!active && displayProcessingStatus !== "UPLOADED" && (
                <button
                  type="button"
                  disabled={retryMutation.isPending}
                  onClick={() => retryMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary text-primary-fg px-3 py-1.5 text-xs font-medium hover:opacity-95 disabled:opacity-60"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  {displayProcessingStatus === "FAILED" || displayProcessingStatus === "CANCELLED"
                    ? "Retry processing"
                    : "Reprocess lecture"}
                </button>
              )}
            </div>
          )}
        </div>

        {(retryMutation.isError || cancelMutation.isError) && (
          <div
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger"
          >
            {retryMutation.error?.message ?? cancelMutation.error?.message}
          </div>
        )}

        {latestRun?.safeErrorMessage && displayProcessingStatus === "FAILED" && (
          <div
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger"
          >
            {latestRun.safeErrorMessage}
          </div>
        )}

        {latestRun?.progressPercent !== null && latestRun?.progressPercent !== undefined && (
          <div className="space-y-1">
            <div className="flex justify-between text-xs text-text-muted">
              <span>Current stage: {displayProcessingStatus}</span>
              <span>{latestRun.progressPercent}%</span>
            </div>
            <div className="h-2 w-full rounded-full bg-bg overflow-hidden">
              <div
                className="h-full bg-primary transition-all duration-300"
                style={{ width: `${latestRun.progressPercent}%` }}
              />
            </div>
          </div>
        )}

        <ol className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
          {PIPELINE_STEPS.map((step, index) => {
            const reached =
              displayProcessingStatus === "COMPLETED" ||
              (currentStepIdx >= 0 && index <= currentStepIdx);
            const isCurrent = step.stage === displayProcessingStatus;
            return (
              <li
                key={step.stage}
                className={`rounded-lg border px-2.5 py-2 ${
                  isCurrent
                    ? "border-primary bg-primary/10 font-medium text-text"
                    : reached
                      ? "border-border bg-bg/60 text-text"
                      : "border-border/60 text-text-muted"
                }`}
              >
                {step.label}
              </li>
            );
          })}
        </ol>

        {processingQuery.data && processingQuery.data.runs.length > 0 && (
          <div className="pt-2 border-t border-border">
            <h3 className="text-xs font-medium text-text-muted uppercase mb-2">Run History</h3>
            <ul className="space-y-1.5 text-xs">
              {processingQuery.data.runs.map((run) => (
                <li
                  key={run.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-bg/50 px-2.5 py-1.5"
                >
                  <span>
                    <span className="font-medium">{run.triggerType}</span> · {run.status} (stage:{" "}
                    {run.currentStage}) · attempts: {run.attemptCount}
                  </span>
                  <span className="text-text-muted">
                    {new Date(run.updatedAt).toLocaleTimeString()}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <div className="space-y-3">
        <div
          role="tablist"
          aria-label="Lecture workspace views"
          className="inline-flex rounded-xl border border-border bg-surface p-1 shadow-sm"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeWorkspaceTab === "transcript"}
            onClick={() => setActiveWorkspaceTab("transcript")}
            className={`rounded-lg px-4 py-1.5 text-sm font-medium transition-colors ${
              activeWorkspaceTab === "transcript"
                ? "bg-primary text-primary-fg"
                : "text-text-muted hover:text-text"
            }`}
          >
            Transcript
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeWorkspaceTab === "notes"}
            onClick={() => setActiveWorkspaceTab("notes")}
            className={`rounded-lg px-4 py-1.5 text-sm font-medium transition-colors ${
              activeWorkspaceTab === "notes"
                ? "bg-primary text-primary-fg"
                : "text-text-muted hover:text-text"
            }`}
          >
            Structured Notes
          </button>
        </div>

        <div role="tabpanel">
          {activeWorkspaceTab === "transcript" ? (
            <TranscriptWorkspace
              lectureId={lecture.id}
              processingStatus={displayProcessingStatus}
              canEdit={lecture.permissions.canEditContent && !previewAsStudent}
              onJumpToTimeMs={
                lecture.permissions.canStreamAudio
                  ? (ms) => {
                      if (audioRef.current) {
                        audioRef.current.currentTime = ms / 1000;
                        void audioRef.current.play().catch(() => {});
                      }
                    }
                  : undefined
              }
            />
          ) : (
            <NotesWorkspace
              lectureId={lecture.id}
              processingStatus={displayProcessingStatus}
              canEdit={lecture.permissions.canEditContent && !previewAsStudent}
            />
          )}
        </div>
      </div>

      <section className="rounded-xl border border-border bg-surface p-5 shadow-sm space-y-3">
        <h2 className="text-base font-semibold">Stored audio assets</h2>
        <ul className="divide-y divide-border text-sm">
          {lecture.assets.map((asset) => (
            <li key={asset.id} className="py-2 flex items-center justify-between gap-3">
              <div>
                <span className="font-medium">{asset.originalFilename}</span>{" "}
                <span className="text-xs text-text-muted">({asset.mimeType})</span>
              </div>
              <div className="text-xs text-text-muted">
                {Math.max(1, Math.round(asset.sizeBytes / 1024))} KB
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
