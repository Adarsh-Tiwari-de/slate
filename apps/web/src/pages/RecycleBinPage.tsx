import type { RecycleBinItemDto } from "@slate/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import { StatusBadge } from "../components/StatusBadge";
import type { ApiClientError } from "../lib/api-client";
import { listRecycleBin, purgeExpiredLectureAdmin, restoreLecture } from "../lib/share-recycle-api";
import { useAuth } from "../lib/use-auth";

function daysRemaining(purgeAfterIso: string, referenceMs: number): number {
  const diffMs = new Date(purgeAfterIso).getTime() - referenceMs;
  return Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
}

export function RecycleBinPage() {
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [confirmPurgeId, setConfirmPurgeId] = useState<string | null>(null);
  const [renderedAtMs] = useState(() => Date.now());

  const recycleQuery = useQuery<RecycleBinItemDto[], ApiClientError>({
    queryKey: ["recycle-bin"],
    queryFn: listRecycleBin,
  });

  const restoreMutation = useMutation({
    mutationFn: (lectureId: string) => restoreLecture(lectureId),
    onSuccess: async (restored) => {
      setFeedback(`Restored "${restored.title}" (${restored.publicationStatus}).`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["recycle-bin"] }),
        queryClient.invalidateQueries({ queryKey: ["lectures"] }),
      ]);
    },
  });

  const purgeMutation = useMutation<void, ApiClientError, string>({
    mutationFn: (lectureId) => purgeExpiredLectureAdmin(lectureId),
    onSuccess: async () => {
      setConfirmPurgeId(null);
      setFeedback("Expired lecture permanently deleted.");
      await queryClient.invalidateQueries({ queryKey: ["recycle-bin"] });
    },
  });

  const items = recycleQuery.data ?? [];
  const isAdmin = session?.user.role === "ADMIN";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <Trash2 className="w-6 h-6 text-text-muted" aria-hidden="true" />
          Recycle Bin
        </h1>
        <p className="text-sm text-text-muted mt-1">
          Soft-deleted lectures stay recoverable for 30 days. Only the original lecture teacher or
          an administrator can restore them before permanent purge.
        </p>
      </div>

      {feedback && (
        <div
          role="status"
          className="rounded-xl border border-success/30 bg-success-bg px-4 py-3 text-sm text-success"
        >
          {feedback}
        </div>
      )}

      {(restoreMutation.isError || purgeMutation.isError) && (
        <div
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger"
        >
          {(restoreMutation.error as ApiClientError | null)?.message ??
            purgeMutation.error?.message}
        </div>
      )}

      {recycleQuery.isLoading ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-sm text-text-muted">
          Loading recycle bin...
        </div>
      ) : recycleQuery.isError ? (
        <div
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger-bg p-5 text-sm text-danger"
        >
          {recycleQuery.error.message}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-text-muted">
          The recycle bin is empty.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const remaining = daysRemaining(item.purgeAfter, renderedAtMs);
            const expired = new Date(item.purgeAfter).getTime() <= renderedAtMs;
            return (
              <article
                key={item.id}
                className="rounded-xl border border-border bg-surface p-4 shadow-sm flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold">{item.title}</h2>
                    {item.preTrashPublicationStatus && (
                      <StatusBadge tone="neutral">Was {item.preTrashPublicationStatus}</StatusBadge>
                    )}
                    <StatusBadge tone={expired ? "danger" : "warning"}>
                      {expired ? "Ready for purge" : `${remaining}d left`}
                    </StatusBadge>
                  </div>
                  <p className="text-xs text-text-muted">
                    {item.courseCode} · {item.subjectCode} ({item.subjectTitle}) · Owner:{" "}
                    {item.ownerTeacherName}
                  </p>
                  <p className="text-xs text-text-muted">
                    Deleted {new Date(item.deletedAt).toLocaleString()} · Purge after{" "}
                    {new Date(item.purgeAfter).toLocaleDateString()}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {item.canRestore && (
                    <button
                      type="button"
                      disabled={restoreMutation.isPending}
                      onClick={() => restoreMutation.mutate(item.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-medium text-primary-fg hover:opacity-90 disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      Restore
                    </button>
                  )}

                  {isAdmin &&
                    expired &&
                    (confirmPurgeId === item.id ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={purgeMutation.isPending}
                          onClick={() => purgeMutation.mutate(item.id)}
                          className="rounded-lg bg-danger px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
                        >
                          Confirm Permanent Purge
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmPurgeId(null)}
                          className="rounded-lg border border-border px-2.5 py-1.5 text-xs hover:bg-surface-elevated"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmPurgeId(item.id)}
                        className="rounded-lg border border-danger/40 bg-danger-bg px-3 py-2 text-xs font-medium text-danger hover:opacity-90"
                      >
                        Purge Expired
                      </button>
                    ))}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
