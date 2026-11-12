import type {
  LectureProcessingStatus,
  TranscriptDetailDto,
  TranscriptSegmentDto,
  TranscriptSpeakerDto,
  TranscriptSpeakerKind,
  TranscriptVersionListResponse,
} from "@slate/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Languages, RefreshCw, Search, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { ApiClientError } from "../lib/api-client";
import {
  createTranscriptVersion,
  getLectureTranscript,
  listTranscriptVersions,
  updateTranscriptSpeaker,
} from "../lib/transcript-api";
import { StatusBadge } from "./StatusBadge";

interface DraftSegmentState {
  text: string;
  speakerId: string | null;
}

interface DraftSpeakerState {
  displayLabel: string;
  speakerKind: TranscriptSpeakerKind;
  isPrimaryTeacher: boolean;
}

function formatTimestampMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function toneForSpeakerKind(
  kind: TranscriptSpeakerKind,
): "info" | "success" | "warning" | "neutral" {
  if (kind === "TEACHER") return "success";
  if (kind === "STUDENT") return "info";
  if (kind === "UNKNOWN") return "warning";
  return "neutral";
}

function isSegmentDirty(seg: TranscriptSegmentDto, draft: DraftSegmentState | undefined): boolean {
  if (!draft) {
    return false;
  }
  return draft.text !== seg.text || draft.speakerId !== seg.speakerId;
}

export function TranscriptWorkspace({
  lectureId,
  processingStatus,
  canEdit,
  onJumpToTimeMs,
}: {
  lectureId: string;
  processingStatus: LectureProcessingStatus;
  canEdit: boolean;
  onJumpToTimeMs?: (startMs: number) => void;
}) {
  const queryClient = useQueryClient();
  const [selectedVersionId, setSelectedVersionId] = useState<string | undefined>(undefined);
  const [searchQuery, setSearchQuery] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(100);
  const [showSpeakersDrawer, setShowSpeakersDrawer] = useState(false);
  const [segmentEditsState, setSegmentEditsState] = useState<{
    versionId: string;
    drafts: Record<string, DraftSegmentState>;
  }>({ versionId: "", drafts: {} });
  const [speakerEditsState, setSpeakerEditsState] = useState<{
    versionId: string;
    drafts: Record<string, DraftSpeakerState>;
  }>({ versionId: "", drafts: {} });
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const shouldFetchTranscript =
    processingStatus === "REVIEW_REQUIRED" ||
    processingStatus === "COMPLETED" ||
    processingStatus === "FAILED";

  const transcriptQuery = useQuery<TranscriptDetailDto, ApiClientError>({
    queryKey: ["lectures", lectureId, "transcript", selectedVersionId ?? "CURRENT"],
    queryFn: ({ signal }) => getLectureTranscript(lectureId, selectedVersionId, signal),
    enabled: shouldFetchTranscript,
    retry: (failureCount, err) => err.statusCode !== 404 && failureCount < 1,
  });

  const versionsQuery = useQuery<TranscriptVersionListResponse, ApiClientError>({
    queryKey: ["lectures", lectureId, "transcript", "versions"],
    queryFn: ({ signal }) => listTranscriptVersions(lectureId, signal),
    enabled: canEdit && shouldFetchTranscript,
  });

  const detail = transcriptQuery.data;
  const loadedVersionId = detail?.version.id ?? "";

  const segmentDrafts = useMemo(
    () => (segmentEditsState.versionId === loadedVersionId ? segmentEditsState.drafts : {}),
    [segmentEditsState, loadedVersionId],
  );

  const speakerDrafts = useMemo(
    () => (speakerEditsState.versionId === loadedVersionId ? speakerEditsState.drafts : {}),
    [speakerEditsState, loadedVersionId],
  );

  const updateSegmentDraft = (seg: TranscriptSegmentDto, next: DraftSegmentState) => {
    setSegmentEditsState((prev) => ({
      versionId: loadedVersionId,
      drafts: {
        ...(prev.versionId === loadedVersionId ? prev.drafts : {}),
        [seg.id]: next,
      },
    }));
  };

  const updateSpeakerDraft = (sp: TranscriptSpeakerDto, next: DraftSpeakerState) => {
    setSpeakerEditsState((prev) => ({
      versionId: loadedVersionId,
      drafts: {
        ...(prev.versionId === loadedVersionId ? prev.drafts : {}),
        [sp.id]: next,
      },
    }));
  };

  const dirtySegmentCount = useMemo(() => {
    if (!detail) {
      return 0;
    }
    return detail.segments.reduce(
      (count, seg) => (isSegmentDirty(seg, segmentDrafts[seg.id]) ? count + 1 : count),
      0,
    );
  }, [detail, segmentDrafts]);

  const hasUnsavedChanges = dirtySegmentCount > 0;

  useEffect(() => {
    if (!hasUnsavedChanges) {
      return;
    }
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [hasUnsavedChanges]);

  const invalidateTranscriptQueries = async () => {
    await queryClient.invalidateQueries({ queryKey: ["lectures", lectureId, "transcript"] });
  };

  const handleMutationError = (error: ApiClientError) => {
    setSaveFeedback(null);
    if (error.statusCode === 409 || error.code === "VERSION_CONFLICT") {
      setConflictMessage(
        "A newer transcript version exists. Reload the latest version before saving your edits.",
      );
      return;
    }
    setConflictMessage(null);
  };

  const saveVersionMutation = useMutation<TranscriptDetailDto, ApiClientError, void>({
    mutationFn: () => {
      if (!detail) {
        throw new Error("Transcript is not loaded.");
      }
      return createTranscriptVersion(lectureId, {
        baseVersionId: detail.version.id,
        makeCurrent: true,
        segments: detail.segments.map((seg) => {
          const draft = segmentDrafts[seg.id];
          return {
            segmentId: seg.id,
            startMs: seg.startMs,
            endMs: seg.endMs,
            text: (draft?.text ?? seg.text).trim() || seg.text,
            speakerId: draft ? draft.speakerId : seg.speakerId,
            languageCode: seg.languageCode,
          };
        }),
      });
    },
    onSuccess: async (updated) => {
      setConflictMessage(null);
      setSelectedVersionId(undefined);
      setSegmentEditsState({ versionId: "", drafts: {} });
      setSaveFeedback(`Saved transcript v${updated.version.versionNumber}.`);
      await invalidateTranscriptQueries();
    },
    onError: handleMutationError,
  });

  const updateSpeakerMutation = useMutation<TranscriptDetailDto, ApiClientError, string>({
    mutationFn: (speakerId) => {
      if (!detail) {
        throw new Error("Transcript is not loaded.");
      }
      const sp = detail.speakers.find((item) => item.id === speakerId);
      const draft =
        speakerDrafts[speakerId] ??
        (sp
          ? {
              displayLabel: sp.displayLabel,
              speakerKind: sp.speakerKind,
              isPrimaryTeacher: sp.isPrimaryTeacher,
            }
          : undefined);
      if (!draft) {
        throw new Error("Speaker draft missing.");
      }
      return updateTranscriptSpeaker(lectureId, speakerId, {
        ifMatchVersion: detail.version.versionNumber,
        displayLabel: draft.displayLabel.trim(),
        speakerKind: draft.speakerKind,
        isPrimaryTeacher: draft.isPrimaryTeacher,
      });
    },
    onSuccess: async (updated) => {
      setConflictMessage(null);
      setSelectedVersionId(undefined);
      setSpeakerEditsState({ versionId: "", drafts: {} });
      setSaveFeedback(`Updated speakers (now v${updated.version.versionNumber}).`);
      await invalidateTranscriptQueries();
    },
    onError: handleMutationError,
  });

  const handleReloadLatest = async () => {
    setSelectedVersionId(undefined);
    setSegmentEditsState({ versionId: "", drafts: {} });
    setSpeakerEditsState({ versionId: "", drafts: {} });
    setConflictMessage(null);
    setSaveFeedback(null);
    await invalidateTranscriptQueries();
  };

  const handleDiscardEdits = () => {
    setSegmentEditsState({ versionId: "", drafts: {} });
    setSaveFeedback(null);
  };

  const speakersById = useMemo(() => {
    const map = new Map<string, TranscriptSpeakerDto>();
    for (const sp of detail?.speakers ?? []) {
      map.set(sp.id, sp);
    }
    return map;
  }, [detail]);

  const filteredSegments = useMemo(() => {
    if (!detail) {
      return [];
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return detail.segments;
    }
    return detail.segments.filter((seg) => {
      const draftText = (segmentDrafts[seg.id]?.text ?? seg.text).toLowerCase();
      const speakerId = segmentDrafts[seg.id]?.speakerId ?? seg.speakerId;
      const speakerName = speakerId ? (speakersById.get(speakerId)?.displayLabel ?? "") : "";
      return draftText.includes(q) || speakerName.toLowerCase().includes(q);
    });
  }, [detail, searchQuery, segmentDrafts, speakersById]);

  const visibleSegments = useMemo(
    () => filteredSegments.slice(0, visibleLimit),
    [filteredSegments, visibleLimit],
  );

  if (!shouldFetchTranscript) {
    return (
      <section className="rounded-xl border border-border bg-surface p-6 shadow-sm">
        <h2 className="text-base font-semibold">Transcript</h2>
        <p className="mt-2 text-sm text-text-muted">
          The transcript will appear here once asynchronous audio transcription completes.
        </p>
      </section>
    );
  }

  if (transcriptQuery.isLoading) {
    return (
      <section className="rounded-xl border border-border bg-surface p-6 shadow-sm text-sm text-text-muted">
        Loading lecture transcript...
      </section>
    );
  }

  if (transcriptQuery.isError) {
    if (transcriptQuery.error.statusCode === 404) {
      return (
        <section className="rounded-xl border border-border bg-surface p-6 shadow-sm">
          <h2 className="text-base font-semibold">Transcript</h2>
          <p className="mt-2 text-sm text-text-muted">
            No transcript version has been generated for this lecture yet.
          </p>
        </section>
      );
    }
    return (
      <section
        role="alert"
        className="rounded-xl border border-danger/30 bg-danger-bg p-4 text-sm text-danger"
      >
        Failed to load transcript: {transcriptQuery.error.message}
      </section>
    );
  }

  if (!detail) {
    return null;
  }

  const isViewingCurrent = detail.version.status === "CURRENT";
  const editingAllowed = canEdit && isViewingCurrent;
  const versions = versionsQuery.data?.items ?? [detail.version];
  const mutationError = saveVersionMutation.error ?? updateSpeakerMutation.error;

  return (
    <section className="rounded-xl border border-border bg-surface p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold">Transcript Workspace</h2>
            <StatusBadge tone={isViewingCurrent ? "success" : "warning"}>
              v{detail.version.versionNumber} • {detail.version.status}
            </StatusBadge>
            <StatusBadge tone="neutral">{detail.version.source}</StatusBadge>
            <StatusBadge tone="info">
              <Languages className="h-3.5 w-3.5" aria-hidden="true" />
              {detail.version.languageMode}
            </StatusBadge>
            {detail.version.providerId === "mock-stt" && (
              <StatusBadge tone="warning">
                Mock mode ({detail.version.modelId ?? "mock"})
              </StatusBadge>
            )}
          </div>
          <p className="text-xs text-text-muted">
            Languages detected:{" "}
            {detail.version.languageDetected.length > 0
              ? detail.version.languageDetected.join(", ")
              : "auto"}
            {detail.version.providerId && detail.version.providerId !== "mock-stt"
              ? ` • Provider: ${detail.version.providerId}${detail.version.modelId ? ` (${detail.version.modelId})` : ""}`
              : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && versions.length > 0 && (
            <label className="flex items-center gap-2 text-xs text-text-muted">
              <span>Version</span>
              <select
                aria-label="Transcript version"
                value={detail.version.id}
                onChange={(e) => {
                  const chosen = versions.find((v) => v.id === e.target.value);
                  setSaveFeedback(null);
                  setConflictMessage(null);
                  setSelectedVersionId(chosen?.status === "CURRENT" ? undefined : e.target.value);
                }}
                className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-text"
              >
                {versions.map((ver) => (
                  <option key={ver.id} value={ver.id}>
                    v{ver.versionNumber} ({ver.source} • {ver.status})
                  </option>
                ))}
              </select>
            </label>
          )}

          {canEdit && (
            <button
              type="button"
              onClick={() => setShowSpeakersDrawer((prev) => !prev)}
              aria-expanded={showSpeakersDrawer}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium hover:bg-surface-elevated"
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              Manage Speakers ({detail.speakers.length})
            </button>
          )}
        </div>
      </div>

      {!isViewingCurrent && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning-bg px-4 py-3 text-sm text-warning">
          <span>
            Viewing historical version v{detail.version.versionNumber}. Switch back to the current
            version to edit speakers or segments.
          </span>
          <button
            type="button"
            onClick={() => {
              void handleReloadLatest();
            }}
            className="rounded-lg border border-warning/40 bg-surface px-3 py-1 text-xs font-medium text-text hover:bg-surface-elevated"
          >
            Jump to current version
          </button>
        </div>
      )}

      {conflictMessage && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger/40 bg-danger-bg px-4 py-3 text-sm text-danger"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {conflictMessage}
          </span>
          <button
            type="button"
            onClick={() => {
              void handleReloadLatest();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-danger/30 bg-surface px-3 py-1.5 text-xs font-medium text-text hover:bg-surface-elevated"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Reload latest version
          </button>
        </div>
      )}

      {mutationError && !conflictMessage && (
        <div
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger"
        >
          {mutationError.message}
        </div>
      )}

      {saveFeedback && (
        <div className="rounded-lg border border-success/30 bg-success-bg px-4 py-2.5 text-sm text-success">
          {saveFeedback}
        </div>
      )}

      {canEdit && showSpeakersDrawer && (
        <div className="rounded-lg border border-border bg-surface-elevated p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Speakers in v{detail.version.versionNumber}</h3>
            {hasUnsavedChanges && (
              <span className="text-xs text-warning">
                Save or discard unsaved segment edits before modifying speaker profiles.
              </span>
            )}
          </div>

          <div className="grid gap-3">
            {detail.speakers.map((speaker) => {
              const draft = speakerDrafts[speaker.id] ?? {
                displayLabel: speaker.displayLabel,
                speakerKind: speaker.speakerKind,
                isPrimaryTeacher: speaker.isPrimaryTeacher,
              };
              const speakerLabelId = speaker.providerLabel ?? speaker.displayLabel;
              return (
                <div
                  key={speaker.id}
                  className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface p-3"
                >
                  <div className="min-w-[180px] flex-1">
                    <label className="block text-[11px] font-medium text-text-muted">
                      Display name {speaker.providerLabel ? `(${speaker.providerLabel})` : ""}
                    </label>
                    <input
                      type="text"
                      aria-label={`Speaker label for ${speakerLabelId}`}
                      disabled={!editingAllowed || updateSpeakerMutation.isPending}
                      value={draft.displayLabel}
                      onChange={(e) =>
                        updateSpeakerDraft(speaker, { ...draft, displayLabel: e.target.value })
                      }
                      className="mt-1 w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-text-muted">Role</label>
                    <select
                      aria-label={`Speaker role for ${speakerLabelId}`}
                      disabled={!editingAllowed || updateSpeakerMutation.isPending}
                      value={draft.speakerKind}
                      onChange={(e) =>
                        updateSpeakerDraft(speaker, {
                          ...draft,
                          speakerKind: e.target.value as TranscriptSpeakerKind,
                        })
                      }
                      className="mt-1 rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm"
                    >
                      <option value="TEACHER">Teacher</option>
                      <option value="STUDENT">Student</option>
                      <option value="UNKNOWN">Unknown</option>
                      <option value="OTHER">Other</option>
                    </select>
                  </div>

                  <label className="mt-4 flex items-center gap-1.5 text-xs text-text-muted">
                    <input
                      type="checkbox"
                      disabled={!editingAllowed || updateSpeakerMutation.isPending}
                      checked={draft.isPrimaryTeacher}
                      onChange={(e) =>
                        updateSpeakerDraft(speaker, {
                          ...draft,
                          isPrimaryTeacher: e.target.checked,
                        })
                      }
                    />
                    Primary Teacher
                  </label>

                  {editingAllowed && (
                    <button
                      type="button"
                      disabled={
                        hasUnsavedChanges ||
                        updateSpeakerMutation.isPending ||
                        draft.displayLabel.trim().length === 0
                      }
                      onClick={() => {
                        setSaveFeedback(null);
                        updateSpeakerMutation.mutate(speaker.id);
                      }}
                      className="mt-4 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-fg hover:opacity-90 disabled:opacity-50"
                    >
                      Save speaker
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-text-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Search transcript"
            placeholder="Search transcript text or speaker..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-lg border border-border bg-surface pl-9 pr-3 py-1.5 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-text-muted">
            Showing {filteredSegments.length} of {detail.segments.length} segments
          </span>

          {editingAllowed && hasUnsavedChanges && (
            <>
              <StatusBadge tone="warning">Unsaved changes ({dirtySegmentCount})</StatusBadge>
              <button
                type="button"
                onClick={handleDiscardEdits}
                disabled={saveVersionMutation.isPending}
                className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-surface-elevated"
              >
                Discard
              </button>
            </>
          )}

          {editingAllowed && (
            <button
              type="button"
              disabled={!hasUnsavedChanges || saveVersionMutation.isPending}
              onClick={() => {
                setSaveFeedback(null);
                saveVersionMutation.mutate();
              }}
              className="rounded-lg bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-fg hover:opacity-90 disabled:opacity-50"
            >
              {saveVersionMutation.isPending ? "Saving..." : "Save new transcript version"}
            </button>
          )}
        </div>
      </div>

      {filteredSegments.length === 0 ? (
        <p className="rounded-lg border border-border bg-surface-elevated p-4 text-sm text-text-muted">
          No transcript segments match your search filter.
        </p>
      ) : (
        <div className="space-y-3">
          {visibleSegments.map((seg) => {
            const draft = segmentDrafts[seg.id] ?? { text: seg.text, speakerId: seg.speakerId };
            const activeSpeakerId = editingAllowed ? draft.speakerId : seg.speakerId;
            const speaker = activeSpeakerId ? speakersById.get(activeSpeakerId) : undefined;
            const dirty = editingAllowed && isSegmentDirty(seg, draft);

            return (
              <div
                key={seg.id}
                className={`rounded-lg border p-3.5 transition-colors ${
                  dirty ? "border-primary/50 bg-surface-elevated" : "border-border bg-surface"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {onJumpToTimeMs ? (
                      <button
                        type="button"
                        onClick={() => onJumpToTimeMs(seg.startMs)}
                        aria-label={`Seek audio to ${formatTimestampMs(seg.startMs)}`}
                        className="font-mono text-xs text-primary hover:underline"
                      >
                        {formatTimestampMs(seg.startMs)} – {formatTimestampMs(seg.endMs)}
                      </button>
                    ) : (
                      <span className="font-mono text-xs text-text-muted">
                        {formatTimestampMs(seg.startMs)} – {formatTimestampMs(seg.endMs)}
                      </span>
                    )}
                    <StatusBadge tone={toneForSpeakerKind(speaker?.speakerKind ?? "UNKNOWN")}>
                      {speaker?.displayLabel ?? "Unassigned speaker"}
                    </StatusBadge>
                    {seg.languageCode && (
                      <span className="rounded border border-border px-1.5 py-0.5 text-[11px] text-text-muted">
                        {seg.languageCode}
                      </span>
                    )}
                    {seg.isEdited && <StatusBadge tone="info">Edited</StatusBadge>}
                    {dirty && <StatusBadge tone="warning">Modified</StatusBadge>}
                    {seg.overlapGroup && (
                      <StatusBadge tone="neutral">Overlapping speech</StatusBadge>
                    )}
                  </div>

                  {editingAllowed && (
                    <select
                      aria-label={`Speaker for segment ${seg.sequenceNumber + 1}`}
                      value={draft.speakerId ?? ""}
                      onChange={(e) => {
                        const nextSpeakerId = e.target.value ? e.target.value : null;
                        updateSegmentDraft(seg, { ...draft, speakerId: nextSpeakerId });
                      }}
                      className="rounded-md border border-border bg-surface px-2 py-1 text-xs"
                    >
                      <option value="">Unassigned speaker</option>
                      {detail.speakers.map((sp) => (
                        <option key={sp.id} value={sp.id}>
                          {sp.displayLabel} ({sp.speakerKind})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {editingAllowed ? (
                  <textarea
                    aria-label={`Transcript text for segment ${seg.sequenceNumber + 1}`}
                    rows={Math.min(6, Math.max(2, Math.ceil(draft.text.length / 95)))}
                    value={draft.text}
                    onChange={(e) => updateSegmentDraft(seg, { ...draft, text: e.target.value })}
                    className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm leading-relaxed"
                  />
                ) : (
                  <p className="text-sm leading-relaxed text-text whitespace-pre-wrap">
                    {seg.text}
                  </p>
                )}
              </div>
            );
          })}

          {filteredSegments.length > visibleSegments.length && (
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + 100)}
                className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-surface-elevated"
              >
                Show 100 more segments ({filteredSegments.length - visibleSegments.length}{" "}
                remaining)
              </button>
              <button
                type="button"
                onClick={() => setVisibleLimit(filteredSegments.length)}
                className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-surface-elevated"
              >
                Show all ({filteredSegments.length})
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
