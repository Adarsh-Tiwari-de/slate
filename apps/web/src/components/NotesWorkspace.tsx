import {
  type GenerateNotesRequest,
  type LectureProcessingStateDto,
  type LectureProcessingStatus,
  type NotesDetailDto,
  type NotesGenerationLanguageMode,
  type NotesVersionListResponse,
  renderStructuredNotesToMarkdown,
  type StructuredNotesContent,
  StructuredNotesContentSchema,
  type StructuredNotesSection,
} from "@slate/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Eye,
  FileText,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { ApiClientError } from "../lib/api-client";
import {
  createNotesVersion,
  generateLectureNotes,
  getLectureNotes,
  listNotesVersions,
} from "../lib/notes-api";
import { StatusBadge } from "./StatusBadge";

function statusTone(
  status: NotesDetailDto["version"]["status"],
): "info" | "success" | "warning" | "neutral" {
  if (status === "CURRENT") return "success";
  if (status === "DRAFT") return "warning";
  return "neutral";
}

function sourceTone(
  source: NotesDetailDto["version"]["source"],
): "info" | "success" | "warning" | "neutral" {
  if (source === "TEACHER_EDIT") return "success";
  if (source === "REPROCESS") return "warning";
  return "info";
}

function sanitizeDraftForSubmit(draft: StructuredNotesContent): StructuredNotesContent {
  return {
    schemaVersion: 1,
    title: draft.title.trim(),
    overview: draft.overview.trim(),
    learningObjectives: draft.learningObjectives.map((item) => item.trim()).filter(Boolean),
    sections: draft.sections.map((section) => ({
      heading: section.heading.trim(),
      summary: section.summary.trim(),
      keyPoints: section.keyPoints.map((item) => item.trim()).filter(Boolean),
      definitions: section.definitions
        .map((def) => ({
          term: def.term.trim(),
          definition: def.definition.trim(),
        }))
        .filter((def) => def.term.length > 0 || def.definition.length > 0),
      examples: section.examples.map((item) => item.trim()).filter(Boolean),
      sourceSegmentIds: section.sourceSegmentIds,
    })),
    importantTerms: draft.importantTerms
      .map((term) => ({
        term: term.term.trim(),
        explanation: term.explanation.trim(),
      }))
      .filter((term) => term.term.length > 0 || term.explanation.length > 0),
    recap: draft.recap.map((item) => item.trim()).filter(Boolean),
    questionsForRevision: draft.questionsForRevision.map((item) => item.trim()).filter(Boolean),
    ...(draft.unclearPoints && draft.unclearPoints.length > 0
      ? { unclearPoints: draft.unclearPoints.map((item) => item.trim()).filter(Boolean) }
      : {}),
  };
}

function StudentNotesStudyView({ content }: { content: StructuredNotesContent }) {
  const [showMarkdown, setShowMarkdown] = useState(false);
  const renderedMarkdown = useMemo(() => renderStructuredNotesToMarkdown(content), [content]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div className="space-y-2 max-w-3xl">
          <h3 className="text-xl font-semibold tracking-tight">{content.title}</h3>
          <p className="text-sm leading-relaxed text-text">{content.overview}</p>
        </div>
        <button
          type="button"
          onClick={() => setShowMarkdown((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-surface-elevated"
        >
          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
          {showMarkdown ? "Study Cards View" : "View Markdown"}
        </button>
      </div>

      {showMarkdown ? (
        <pre className="whitespace-pre-wrap rounded-lg border border-border bg-bg p-4 text-xs leading-relaxed font-mono overflow-x-auto">
          {renderedMarkdown}
        </pre>
      ) : (
        <div className="space-y-5">
          {content.learningObjectives.length > 0 && (
            <section className="rounded-lg border border-border bg-bg/50 p-4 space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Learning Objectives
              </h4>
              <ul className="list-disc pl-5 space-y-1 text-sm">
                {content.learningObjectives.map((obj, idx) => (
                  <li key={`${idx}-${obj}`}>{obj}</li>
                ))}
              </ul>
            </section>
          )}

          <div className="space-y-4">
            {content.sections.map((section, idx) => (
              <article
                key={`${idx}-${section.heading}`}
                className="rounded-lg border border-border bg-bg/40 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-base font-semibold">{section.heading}</h4>
                  {section.sourceSegmentIds.length > 0 && (
                    <span className="text-[11px] text-text-muted">
                      Grounded in {section.sourceSegmentIds.length} transcript segment
                      {section.sourceSegmentIds.length === 1 ? "" : "s"}
                    </span>
                  )}
                </div>
                <p className="text-sm leading-relaxed">{section.summary}</p>

                {section.keyPoints.length > 0 && (
                  <div className="space-y-1">
                    <h5 className="text-xs font-semibold text-text-muted uppercase">Key Points</h5>
                    <ul className="list-disc pl-5 space-y-1 text-sm">
                      {section.keyPoints.map((kp, kIdx) => (
                        <li key={kIdx}>{kp}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {section.definitions.length > 0 && (
                  <div className="space-y-1.5">
                    <h5 className="text-xs font-semibold text-text-muted uppercase">Definitions</h5>
                    <dl className="space-y-1.5 text-sm">
                      {section.definitions.map((def, dIdx) => (
                        <div
                          key={dIdx}
                          className="rounded-md bg-surface px-3 py-2 border border-border/60"
                        >
                          <dt className="font-semibold inline">{def.term}: </dt>
                          <dd className="inline text-text-muted">{def.definition}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}

                {section.examples.length > 0 && (
                  <div className="space-y-1">
                    <h5 className="text-xs font-semibold text-text-muted uppercase">Examples</h5>
                    <ul className="list-disc pl-5 space-y-1 text-sm text-text-muted">
                      {section.examples.map((ex, eIdx) => (
                        <li key={eIdx}>{ex}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </article>
            ))}
          </div>

          {content.importantTerms.length > 0 && (
            <section className="rounded-lg border border-border bg-bg/50 p-4 space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Important Terms
              </h4>
              <dl className="grid gap-2 sm:grid-cols-2 text-sm">
                {content.importantTerms.map((term, idx) => (
                  <div key={idx} className="rounded-md border border-border/70 bg-surface p-2.5">
                    <dt className="font-semibold">{term.term}</dt>
                    <dd className="mt-0.5 text-xs text-text-muted">{term.explanation}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {(content.recap.length > 0 || content.questionsForRevision.length > 0) && (
            <div className="grid gap-4 md:grid-cols-2">
              {content.recap.length > 0 && (
                <section className="rounded-lg border border-border bg-bg/50 p-4 space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                    Recap
                  </h4>
                  <ul className="list-disc pl-5 space-y-1 text-sm">
                    {content.recap.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </section>
              )}
              {content.questionsForRevision.length > 0 && (
                <section className="rounded-lg border border-border bg-bg/50 p-4 space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                    Questions for Revision
                  </h4>
                  <ol className="list-decimal pl-5 space-y-1 text-sm">
                    {content.questionsForRevision.map((q, idx) => (
                      <li key={idx}>{q}</li>
                    ))}
                  </ol>
                </section>
              )}
            </div>
          )}

          {content.unclearPoints && content.unclearPoints.length > 0 && (
            <section className="rounded-lg border border-warning/40 bg-warning-bg/30 p-4 space-y-1.5">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-warning">
                Clarifications Needed
              </h4>
              <ul className="list-disc pl-5 space-y-1 text-sm">
                {content.unclearPoints.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

function StringArrayEditor({
  label,
  items,
  onChange,
  addLabel,
  placeholder,
}: {
  label: string;
  items: string[];
  onChange: (next: string[]) => void;
  addLabel: string;
  placeholder: string;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-text-muted">{label}</span>
        <button
          type="button"
          onClick={() => onChange([...items, ""])}
          className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 text-[11px] font-medium hover:bg-surface-elevated"
        >
          <Plus className="h-3 w-3" aria-hidden="true" />
          {addLabel}
        </button>
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-text-muted italic">None added yet.</p>
      ) : (
        <div className="space-y-1.5">
          {items.map((value, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <input
                type="text"
                aria-label={`${label} ${idx + 1}`}
                value={value}
                placeholder={placeholder}
                onChange={(event) => {
                  const next = [...items];
                  next[idx] = event.target.value;
                  onChange(next);
                }}
                className="flex-1 rounded-md border border-border bg-bg px-2.5 py-1.5 text-sm focus:border-primary focus:outline-none"
              />
              <button
                type="button"
                aria-label={`Remove ${label} ${idx + 1}`}
                onClick={() => onChange(items.filter((_, i) => i !== idx))}
                className="rounded-md border border-border p-1.5 text-text-muted hover:text-danger hover:border-danger/50"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function NotesWorkspace({
  lectureId,
  processingStatus,
  canEdit,
}: {
  lectureId: string;
  processingStatus: LectureProcessingStatus;
  canEdit: boolean;
}) {
  const queryClient = useQueryClient();
  const [selectedVersionId, setSelectedVersionId] = useState<string | undefined>(undefined);
  const [draftState, setDraftState] = useState<{
    versionId: string;
    content: StructuredNotesContent;
  } | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [targetLanguageMode, setTargetLanguageMode] =
    useState<NotesGenerationLanguageMode>("SOURCE");
  const [showOverwriteConfirm, setShowOverwriteConfirm] = useState(false);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const shouldFetchNotes =
    processingStatus === "REVIEW_REQUIRED" ||
    processingStatus === "COMPLETED" ||
    processingStatus === "FAILED";

  const notesQuery = useQuery<NotesDetailDto, ApiClientError>({
    queryKey: ["lectures", lectureId, "notes", selectedVersionId ?? "CURRENT"],
    queryFn: ({ signal }) => getLectureNotes(lectureId, selectedVersionId, signal),
    enabled: shouldFetchNotes,
    retry: (failureCount, err) => err.statusCode !== 404 && failureCount < 1,
  });

  const versionsQuery = useQuery<NotesVersionListResponse, ApiClientError>({
    queryKey: ["lectures", lectureId, "notes", "versions"],
    queryFn: ({ signal }) => listNotesVersions(lectureId, signal),
    enabled: canEdit && shouldFetchNotes,
  });

  const detail = notesQuery.data;
  const loadedVersionId = detail?.version.id ?? "";

  const draftContent = useMemo<StructuredNotesContent | null>(() => {
    if (!detail) {
      return null;
    }
    if (draftState && draftState.versionId === loadedVersionId) {
      return draftState.content;
    }
    return detail.content;
  }, [detail, draftState, loadedVersionId]);

  const hasUnsavedChanges = useMemo(() => {
    if (!detail || !draftState || draftState.versionId !== loadedVersionId) {
      return false;
    }
    return JSON.stringify(draftState.content) !== JSON.stringify(detail.content);
  }, [detail, draftState, loadedVersionId]);

  useEffect(() => {
    if (!hasUnsavedChanges || !canEdit) {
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
  }, [hasUnsavedChanges, canEdit]);

  const invalidateNotesAndProcessing = async () => {
    await queryClient.invalidateQueries({ queryKey: ["lectures", lectureId, "notes"] });
  };

  const updateDraft = (updater: (current: StructuredNotesContent) => StructuredNotesContent) => {
    if (!detail || !draftContent) {
      return;
    }
    setValidationError(null);
    setSaveFeedback(null);
    setDraftState({
      versionId: loadedVersionId,
      content: updater(draftContent),
    });
  };

  const updateSection = (
    index: number,
    updater: (section: StructuredNotesSection) => StructuredNotesSection,
  ) => {
    updateDraft((current) => ({
      ...current,
      sections: current.sections.map((sec, idx) => (idx === index ? updater(sec) : sec)),
    }));
  };

  const saveVersionMutation = useMutation<NotesDetailDto, ApiClientError, void>({
    mutationFn: () => {
      if (!detail || !draftContent) {
        throw new Error("Notes are not loaded.");
      }
      const sanitized = sanitizeDraftForSubmit(draftContent);
      const parsed = StructuredNotesContentSchema.safeParse(sanitized);
      if (!parsed.success) {
        const message =
          parsed.error.issues[0]?.message ?? "Please complete all required notes fields.";
        setValidationError(message);
        throw new Error(message);
      }
      return createNotesVersion(lectureId, {
        baseVersionId: detail.version.id,
        makeCurrent: true,
        content: parsed.data,
      });
    },
    onSuccess: async (saved) => {
      setConflictMessage(null);
      setValidationError(null);
      setSelectedVersionId(undefined);
      setDraftState(null);
      setSaveFeedback(`Saved notes v${saved.version.versionNumber}.`);
      await invalidateNotesAndProcessing();
    },
    onError: (error) => {
      setSaveFeedback(null);
      if (error.statusCode === 409 || error.code === "VERSION_CONFLICT") {
        setConflictMessage(
          "A newer notes version exists. Reload the latest version before saving your edits.",
        );
      }
    },
  });

  const generateMutation = useMutation<
    LectureProcessingStateDto,
    ApiClientError,
    Partial<GenerateNotesRequest>
  >({
    mutationFn: (payload) => generateLectureNotes(lectureId, payload),
    onSuccess: async () => {
      setShowOverwriteConfirm(false);
      setConflictMessage(null);
      setSaveFeedback(
        "Queued asynchronous notes regeneration. Live status will update when ready.",
      );
      await queryClient.invalidateQueries({ queryKey: ["lectures", lectureId, "processing"] });
      await queryClient.invalidateQueries({ queryKey: ["lectures", lectureId] });
      await invalidateNotesAndProcessing();
    },
  });

  const handleTriggerRegenerate = () => {
    setSaveFeedback(null);
    if (detail?.version.source === "TEACHER_EDIT" && !showOverwriteConfirm) {
      setShowOverwriteConfirm(true);
      return;
    }
    generateMutation.mutate({
      targetLanguageMode,
      confirmOverwriteEdited: false,
    });
  };

  const handleReloadLatest = async () => {
    setSelectedVersionId(undefined);
    setDraftState(null);
    setConflictMessage(null);
    setValidationError(null);
    setSaveFeedback(null);
    await invalidateNotesAndProcessing();
  };

  const handleDiscardChanges = () => {
    setDraftState(null);
    setValidationError(null);
    setSaveFeedback(null);
  };

  if (!shouldFetchNotes) {
    return (
      <section className="rounded-xl border border-border bg-surface p-6 shadow-sm">
        <h2 className="text-base font-semibold">Structured Notes</h2>
        <p className="mt-2 text-sm text-text-muted">
          Structured study notes will be generated asynchronously after audio transcription
          completes.
        </p>
      </section>
    );
  }

  if (notesQuery.isLoading) {
    return (
      <section className="rounded-xl border border-border bg-surface p-6 shadow-sm text-sm text-text-muted">
        Loading structured notes...
      </section>
    );
  }

  if (notesQuery.isError) {
    if (notesQuery.error.statusCode === 404) {
      return (
        <section className="rounded-xl border border-border bg-surface p-6 shadow-sm space-y-4">
          <div>
            <h2 className="text-base font-semibold">Structured Notes</h2>
            <p className="mt-2 text-sm text-text-muted">
              No structured study notes exist for this lecture yet.
            </p>
          </div>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-xs font-medium text-text-muted">
                Notes language{" "}
                <select
                  aria-label="Target notes language"
                  value={targetLanguageMode}
                  onChange={(event) =>
                    setTargetLanguageMode(event.target.value as NotesGenerationLanguageMode)
                  }
                  className="ml-1.5 rounded-lg border border-border bg-bg px-2.5 py-1.5 text-xs font-medium text-text"
                >
                  <option value="SOURCE">Match lecture language (HI / EN / Hinglish)</option>
                  <option value="ENGLISH">Translate to English</option>
                </select>
              </label>
              <button
                type="button"
                disabled={generateMutation.isPending}
                onClick={() =>
                  generateMutation.mutate({
                    targetLanguageMode,
                    confirmOverwriteEdited: false,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-medium text-primary-fg hover:opacity-90 disabled:opacity-60"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {generateMutation.isPending ? "Queueing..." : "Generate structured notes"}
              </button>
            </div>
          )}
          {generateMutation.isError && (
            <div
              role="alert"
              className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger"
            >
              {generateMutation.error.message}
            </div>
          )}
          {saveFeedback && (
            <div className="rounded-lg border border-success/30 bg-success-bg px-3 py-2 text-xs text-success">
              {saveFeedback}
            </div>
          )}
        </section>
      );
    }

    return (
      <section className="rounded-xl border border-border bg-surface p-6 shadow-sm space-y-3">
        <div
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger"
        >
          {notesQuery.error.message}
        </div>
        <button
          type="button"
          onClick={() => void notesQuery.refetch()}
          className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-surface-elevated"
        >
          Retry
        </button>
      </section>
    );
  }

  if (!detail || !draftContent) {
    return null;
  }

  const versionItems = versionsQuery.data?.items ?? [detail.version];
  const isMockProvider = detail.version.providerId?.startsWith("mock") ?? false;
  const readOnlyMode = !canEdit || showPreview;

  return (
    <section className="rounded-xl border border-border bg-surface p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold">Structured Notes</h2>
            <StatusBadge tone={statusTone(detail.version.status)}>
              v{detail.version.versionNumber} · {detail.version.status}
            </StatusBadge>
            <StatusBadge tone={sourceTone(detail.version.source)}>
              {detail.version.source}
            </StatusBadge>
            <span className="inline-flex items-center rounded-full border border-border bg-bg px-2.5 py-0.5 text-xs font-medium text-text">
              Generated from transcript version v{detail.version.transcriptVersionNumber}
            </span>
            <StatusBadge tone="neutral">{detail.version.languageMode}</StatusBadge>
            {isMockProvider && <StatusBadge tone="warning">Mock mode</StatusBadge>}
          </div>
          <p className="text-xs text-text-muted">
            {detail.version.providerId
              ? `Provider: ${detail.version.providerId}`
              : "Edited by teacher"}
            {detail.version.modelId ? ` (${detail.version.modelId})` : ""}
          </p>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            {versionItems.length > 0 && (
              <select
                aria-label="Notes version"
                value={selectedVersionId ?? detail.version.id}
                onChange={(event) => {
                  const chosen = event.target.value;
                  setSelectedVersionId(chosen === detail.version.id ? selectedVersionId : chosen);
                  setDraftState(null);
                  setConflictMessage(null);
                  setValidationError(null);
                  setSaveFeedback(null);
                }}
                className="rounded-lg border border-border bg-bg px-2.5 py-1.5 text-xs font-medium"
              >
                {versionItems.map((ver) => (
                  <option key={ver.id} value={ver.id}>
                    v{ver.versionNumber} · {ver.source} · {ver.status} (transcript v
                    {ver.transcriptVersionNumber})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setShowPreview((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-surface-elevated"
            >
              {showPreview ? (
                <>
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  Edit Notes
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  Preview Student View
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {canEdit && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-bg/60 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="text-xs font-medium text-text-muted">
              Regenerate language{" "}
              <select
                aria-label="Target notes language"
                value={targetLanguageMode}
                onChange={(event) =>
                  setTargetLanguageMode(event.target.value as NotesGenerationLanguageMode)
                }
                className="ml-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-medium text-text"
              >
                <option value="SOURCE">Lecture language (HI / EN / Hinglish)</option>
                <option value="ENGLISH">Translate to English</option>
              </select>
            </label>
            <button
              type="button"
              disabled={generateMutation.isPending}
              onClick={handleTriggerRegenerate}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium hover:bg-surface-elevated disabled:opacity-60"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {generateMutation.isPending ? "Queueing regeneration..." : "Regenerate notes"}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasUnsavedChanges && (
              <>
                <span className="text-xs font-medium text-warning">Unsaved edits</span>
                <button
                  type="button"
                  onClick={handleDiscardChanges}
                  className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-surface-elevated"
                >
                  Discard changes
                </button>
                <button
                  type="button"
                  disabled={saveVersionMutation.isPending}
                  onClick={() => saveVersionMutation.mutate()}
                  className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-fg hover:opacity-90 disabled:opacity-60"
                >
                  {saveVersionMutation.isPending ? "Saving..." : "Save new version"}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {showOverwriteConfirm && canEdit && (
        <div
          role="alert"
          className="rounded-lg border border-warning/40 bg-warning-bg px-4 py-3 text-xs space-y-2.5"
        >
          <div className="flex items-start gap-2 font-medium text-warning">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              Current notes were edited by a teacher. Confirm whether regenerating should replace
              the active notes or save an alternate draft without replacing your edits.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={generateMutation.isPending}
              onClick={() =>
                generateMutation.mutate({
                  targetLanguageMode,
                  confirmOverwriteEdited: true,
                })
              }
              className="rounded-md bg-primary px-3 py-1.5 font-medium text-primary-fg hover:opacity-90 disabled:opacity-60"
            >
              Confirm overwrite & regenerate
            </button>
            <button
              type="button"
              disabled={generateMutation.isPending}
              onClick={() =>
                generateMutation.mutate({
                  targetLanguageMode,
                  confirmOverwriteEdited: false,
                })
              }
              className="rounded-md border border-border bg-surface px-3 py-1.5 font-medium hover:bg-surface-elevated disabled:opacity-60"
            >
              Regenerate as draft only
            </button>
            <button
              type="button"
              onClick={() => setShowOverwriteConfirm(false)}
              className="rounded-md border border-border px-3 py-1.5 font-medium hover:bg-surface-elevated"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {conflictMessage && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning-bg px-4 py-3 text-xs text-warning"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{conflictMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => void handleReloadLatest()}
            className="inline-flex items-center gap-1 rounded-md border border-warning/50 bg-surface px-2.5 py-1 font-medium text-text hover:bg-surface-elevated"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Reload latest version
          </button>
        </div>
      )}

      {(validationError ||
        (saveVersionMutation.isError &&
          saveVersionMutation.error.statusCode !== 409 &&
          !validationError) ||
        generateMutation.isError) && (
        <div
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger"
        >
          {validationError ??
            (generateMutation.isError
              ? generateMutation.error.message
              : saveVersionMutation.error?.message)}
        </div>
      )}

      {saveFeedback && (
        <div className="rounded-lg border border-success/30 bg-success-bg px-3 py-2 text-xs text-success">
          {saveFeedback}
        </div>
      )}

      {readOnlyMode ? (
        <StudentNotesStudyView content={draftContent} />
      ) : (
        <div className="space-y-5">
          <div className="rounded-lg border border-border bg-bg/40 p-4 space-y-3">
            <div>
              <label
                className="block text-xs font-medium text-text-muted mb-1"
                htmlFor="notes-title"
              >
                Notes Title
              </label>
              <input
                id="notes-title"
                type="text"
                value={draftContent.title}
                onChange={(event) =>
                  updateDraft((current) => ({ ...current, title: event.target.value }))
                }
                className="w-full rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-medium focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label
                className="block text-xs font-medium text-text-muted mb-1"
                htmlFor="notes-overview"
              >
                Overview
              </label>
              <textarea
                id="notes-overview"
                rows={3}
                value={draftContent.overview}
                onChange={(event) =>
                  updateDraft((current) => ({ ...current, overview: event.target.value }))
                }
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm leading-relaxed focus:border-primary focus:outline-none"
              />
            </div>

            <StringArrayEditor
              label="Learning Objectives"
              items={draftContent.learningObjectives}
              addLabel="Add objective"
              placeholder="Understand key concept..."
              onChange={(learningObjectives) =>
                updateDraft((current) => ({ ...current, learningObjectives }))
              }
            />
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Sections ({draftContent.sections.length})</h3>
              <button
                type="button"
                onClick={() =>
                  updateDraft((current) => ({
                    ...current,
                    sections: [
                      ...current.sections,
                      {
                        heading: `Section ${current.sections.length + 1}`,
                        summary: "",
                        keyPoints: [],
                        definitions: [],
                        examples: [],
                        sourceSegmentIds: [],
                      },
                    ],
                  }))
                }
                className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs font-medium hover:bg-surface-elevated"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add section
              </button>
            </div>

            {draftContent.sections.map((section, sIdx) => (
              <div key={sIdx} className="rounded-lg border border-border bg-bg/40 p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex-1">
                    <label className="block text-xs font-medium text-text-muted mb-1">
                      Section {sIdx + 1} Heading
                      <input
                        type="text"
                        value={section.heading}
                        onChange={(event) =>
                          updateSection(sIdx, (sec) => ({
                            ...sec,
                            heading: event.target.value,
                          }))
                        }
                        className="mt-1 w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm font-medium focus:border-primary focus:outline-none"
                      />
                    </label>
                  </div>
                  <div className="flex items-center gap-2 pt-4">
                    <span className="text-[11px] text-text-muted">
                      {section.sourceSegmentIds.length} segment
                      {section.sourceSegmentIds.length === 1 ? "" : "s"}
                    </span>
                    <button
                      type="button"
                      disabled={draftContent.sections.length <= 1}
                      aria-label={`Remove section ${sIdx + 1}`}
                      onClick={() =>
                        updateDraft((current) => ({
                          ...current,
                          sections: current.sections.filter((_, idx) => idx !== sIdx),
                        }))
                      }
                      className="rounded-md border border-border p-1.5 text-text-muted hover:text-danger hover:border-danger/50 disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-text-muted mb-1">
                    Section {sIdx + 1} Summary
                    <textarea
                      rows={3}
                      value={section.summary}
                      onChange={(event) =>
                        updateSection(sIdx, (sec) => ({
                          ...sec,
                          summary: event.target.value,
                        }))
                      }
                      className="mt-1 w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm leading-relaxed focus:border-primary focus:outline-none"
                    />
                  </label>
                </div>

                <StringArrayEditor
                  label={`Section ${sIdx + 1} Key Point`}
                  items={section.keyPoints}
                  addLabel="Add key point"
                  placeholder="Key takeaway..."
                  onChange={(keyPoints) => updateSection(sIdx, (sec) => ({ ...sec, keyPoints }))}
                />

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-text-muted">
                      Section {sIdx + 1} Definitions
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateSection(sIdx, (sec) => ({
                          ...sec,
                          definitions: [...sec.definitions, { term: "", definition: "" }],
                        }))
                      }
                      className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 text-[11px] font-medium hover:bg-surface-elevated"
                    >
                      <Plus className="h-3 w-3" aria-hidden="true" />
                      Add definition
                    </button>
                  </div>
                  {section.definitions.map((def, dIdx) => (
                    <div key={dIdx} className="grid gap-2 sm:grid-cols-[1fr_2fr_auto] items-center">
                      <input
                        type="text"
                        aria-label={`Section ${sIdx + 1} definition ${dIdx + 1} term`}
                        value={def.term}
                        placeholder="Term"
                        onChange={(event) =>
                          updateSection(sIdx, (sec) => ({
                            ...sec,
                            definitions: sec.definitions.map((item, i) =>
                              i === dIdx ? { ...item, term: event.target.value } : item,
                            ),
                          }))
                        }
                        className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs focus:border-primary focus:outline-none"
                      />
                      <input
                        type="text"
                        aria-label={`Section ${sIdx + 1} definition ${dIdx + 1} text`}
                        value={def.definition}
                        placeholder="Definition"
                        onChange={(event) =>
                          updateSection(sIdx, (sec) => ({
                            ...sec,
                            definitions: sec.definitions.map((item, i) =>
                              i === dIdx ? { ...item, definition: event.target.value } : item,
                            ),
                          }))
                        }
                        className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs focus:border-primary focus:outline-none"
                      />
                      <button
                        type="button"
                        aria-label={`Remove section ${sIdx + 1} definition ${dIdx + 1}`}
                        onClick={() =>
                          updateSection(sIdx, (sec) => ({
                            ...sec,
                            definitions: sec.definitions.filter((_, i) => i !== dIdx),
                          }))
                        }
                        className="rounded-md border border-border p-1.5 text-text-muted hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>

                <StringArrayEditor
                  label={`Section ${sIdx + 1} Example`}
                  items={section.examples}
                  addLabel="Add example"
                  placeholder="Concrete classroom example..."
                  onChange={(examples) => updateSection(sIdx, (sec) => ({ ...sec, examples }))}
                />
              </div>
            ))}
          </div>

          <div className="rounded-lg border border-border bg-bg/40 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-text-muted">Important Terms</span>
              <button
                type="button"
                onClick={() =>
                  updateDraft((current) => ({
                    ...current,
                    importantTerms: [...current.importantTerms, { term: "", explanation: "" }],
                  }))
                }
                className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 text-[11px] font-medium hover:bg-surface-elevated"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                Add term
              </button>
            </div>
            {draftContent.importantTerms.map((term, idx) => (
              <div key={idx} className="grid gap-2 sm:grid-cols-[1fr_2fr_auto] items-center">
                <input
                  type="text"
                  aria-label={`Important term ${idx + 1} name`}
                  value={term.term}
                  placeholder="Term"
                  onChange={(event) =>
                    updateDraft((current) => ({
                      ...current,
                      importantTerms: current.importantTerms.map((item, i) =>
                        i === idx ? { ...item, term: event.target.value } : item,
                      ),
                    }))
                  }
                  className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs focus:border-primary focus:outline-none"
                />
                <input
                  type="text"
                  aria-label={`Important term ${idx + 1} explanation`}
                  value={term.explanation}
                  placeholder="Explanation"
                  onChange={(event) =>
                    updateDraft((current) => ({
                      ...current,
                      importantTerms: current.importantTerms.map((item, i) =>
                        i === idx ? { ...item, explanation: event.target.value } : item,
                      ),
                    }))
                  }
                  className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs focus:border-primary focus:outline-none"
                />
                <button
                  type="button"
                  aria-label={`Remove important term ${idx + 1}`}
                  onClick={() =>
                    updateDraft((current) => ({
                      ...current,
                      importantTerms: current.importantTerms.filter((_, i) => i !== idx),
                    }))
                  }
                  className="rounded-md border border-border p-1.5 text-text-muted hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-border bg-bg/40 p-4">
              <StringArrayEditor
                label="Recap Point"
                items={draftContent.recap}
                addLabel="Add recap point"
                placeholder="Key summary point..."
                onChange={(recap) => updateDraft((current) => ({ ...current, recap }))}
              />
            </div>
            <div className="rounded-lg border border-border bg-bg/40 p-4">
              <StringArrayEditor
                label="Revision Question"
                items={draftContent.questionsForRevision}
                addLabel="Add question"
                placeholder="Practice or review question..."
                onChange={(questionsForRevision) =>
                  updateDraft((current) => ({ ...current, questionsForRevision }))
                }
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
