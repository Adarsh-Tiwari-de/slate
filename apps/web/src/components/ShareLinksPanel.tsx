import type { CreateShareLinkResponseDto, ShareLinkDto } from "@slate/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Link2, Trash2 } from "lucide-react";
import { useState } from "react";
import type { ApiClientError } from "../lib/api-client";
import { createShareLink, listShareLinks, revokeShareLink } from "../lib/share-recycle-api";
import { StatusBadge } from "./StatusBadge";

interface ShareLinksPanelProps {
  lectureId: string;
  isPublished: boolean;
}

export function ShareLinksPanel({ lectureId, isPublished }: ShareLinksPanelProps) {
  const queryClient = useQueryClient();
  const [isOpen, setIsOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [createdOnce, setCreatedOnce] = useState<CreateShareLinkResponseDto | null>(null);
  const [copied, setCopied] = useState(false);

  const linksQuery = useQuery<ShareLinkDto[], ApiClientError>({
    queryKey: ["share-links", lectureId],
    queryFn: () => listShareLinks(lectureId),
    enabled: isOpen,
  });

  const createMutation = useMutation<CreateShareLinkResponseDto, ApiClientError>({
    mutationFn: () => createShareLink(lectureId, label.trim() ? { label: label.trim() } : {}),
    onSuccess: async (created) => {
      setCreatedOnce(created);
      setLabel("");
      setCopied(false);
      await queryClient.invalidateQueries({ queryKey: ["share-links", lectureId] });
    },
  });

  const revokeMutation = useMutation<void, ApiClientError, string>({
    mutationFn: (shareLinkId) => revokeShareLink(lectureId, shareLinkId),
    onSuccess: async (_data, shareLinkId) => {
      if (createdOnce?.shareLink.id === shareLinkId) {
        setCreatedOnce(null);
      }
      await queryClient.invalidateQueries({ queryKey: ["share-links", lectureId] });
    },
  });

  async function handleCopy(url: string) {
    try {
      await navigator.clipboard?.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="rounded-xl border border-border bg-surface p-4 shadow-sm space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-1.5">
            <Link2 className="w-4 h-4 text-text-muted" aria-hidden="true" />
            Share Links
          </h2>
          <p className="text-xs text-text-muted mt-0.5">
            Generate unguessable read-only links for published lectures. Links remain active until
            revoked.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-surface-elevated"
        >
          {isOpen ? "Hide Share Links" : "Manage Share Links"}
        </button>
      </div>

      {isOpen && (
        <div className="pt-3 border-t border-border space-y-4">
          {!isPublished ? (
            <div className="rounded-lg border border-warning/40 bg-warning-bg px-3.5 py-2 text-xs text-warning">
              Publish this lecture first before creating new share links.
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate();
              }}
              className="flex flex-wrap items-end gap-2"
            >
              <label className="flex-1 min-w-[200px] space-y-1 text-xs">
                <span className="font-medium text-text-muted">Optional link label</span>
                <input
                  type="text"
                  value={label}
                  maxLength={120}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Guest syllabus handout"
                  className="w-full rounded-lg border border-border bg-bg px-3 py-1.5 text-sm"
                />
              </label>
              <button
                type="submit"
                disabled={createMutation.isPending}
                className="rounded-lg bg-primary px-3.5 py-2 text-xs font-medium text-primary-fg hover:opacity-90 disabled:opacity-50"
              >
                {createMutation.isPending ? "Creating..." : "Create Share Link"}
              </button>
            </form>
          )}

          {createMutation.isError && (
            <div
              role="alert"
              className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger"
            >
              {createMutation.error.message}
            </div>
          )}

          {createdOnce && (
            <div className="rounded-lg border border-success/40 bg-success-bg p-3 space-y-2">
              <div className="text-xs font-semibold text-success">
                Share link created — copy this URL now. For security, the full token is only shown
                once.
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="flex-1 rounded bg-surface px-2.5 py-1.5 text-xs font-mono border border-border break-all">
                  {createdOnce.shareUrl}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopy(createdOnce.shareUrl)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium hover:bg-surface-elevated"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      Copy Link
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {linksQuery.isLoading ? (
            <p className="text-xs text-text-muted">Loading share links...</p>
          ) : linksQuery.isError ? (
            <div
              role="alert"
              className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger"
            >
              {linksQuery.error.message}
            </div>
          ) : (linksQuery.data ?? []).length === 0 ? (
            <p className="text-xs text-text-muted">No share links have been created yet.</p>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {(linksQuery.data ?? []).map((link) => (
                <div
                  key={link.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm">
                        {link.label ?? "Untitled Share Link"}
                      </span>
                      <StatusBadge tone={link.revokedAt ? "danger" : "success"}>
                        {link.revokedAt ? "Revoked" : "Active"}
                      </StatusBadge>
                    </div>
                    <div className="text-text-muted font-mono">
                      Prefix: {link.tokenPrefix}… · Views: {link.accessCount} · Created{" "}
                      {new Date(link.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                  {!link.revokedAt && (
                    <button
                      type="button"
                      disabled={revokeMutation.isPending}
                      onClick={() => revokeMutation.mutate(link.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-danger/40 bg-danger-bg px-2.5 py-1.5 text-xs font-medium text-danger hover:opacity-90 disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
