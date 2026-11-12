import type { AuditEventsListData } from "@slate/contracts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiRequest, type ApiClientError } from "../lib/api-client";

export function AdminAuditEventsPage() {
  const [actionFilter, setActionFilter] = useState("");
  const [resourceFilter, setResourceFilter] = useState("");
  const [cursor, setCursor] = useState<string | undefined>(undefined);

  const queryKey = ["admin", "audit-events", actionFilter, resourceFilter, cursor ?? ""] as const;

  const auditQuery = useQuery<AuditEventsListData, ApiClientError>({
    queryKey,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      params.set("limit", "20");
      if (actionFilter.trim()) {
        params.set("action", actionFilter.trim());
      }
      if (resourceFilter.trim()) {
        params.set("resourceType", resourceFilter.trim());
      }
      if (cursor) {
        params.set("cursor", cursor);
      }
      return apiRequest<AuditEventsListData>(`/api/v1/admin/audit-events?${params.toString()}`, {
        signal,
      });
    },
    retry: false,
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Audit logs</h1>
        <p className="text-sm text-text-muted mt-1">
          Append-only security and lifecycle events across Slate.
        </p>
      </div>

      <div className="flex flex-wrap gap-3 rounded-xl border border-border bg-surface p-4">
        <div className="flex-1 min-w-48">
          <label
            htmlFor="audit-action-filter"
            className="block text-xs font-medium text-text-muted mb-1"
          >
            Filter by action
          </label>
          <input
            id="audit-action-filter"
            type="text"
            value={actionFilter}
            onChange={(e) => {
              setCursor(undefined);
              setActionFilter(e.target.value);
            }}
            placeholder="e.g. AUTH_LOGIN_SUCCEEDED"
            className="w-full rounded-md border border-border bg-surface px-3 py-1.5 text-sm"
          />
        </div>
        <div className="flex-1 min-w-40">
          <label
            htmlFor="audit-resource-filter"
            className="block text-xs font-medium text-text-muted mb-1"
          >
            Filter by resource type
          </label>
          <input
            id="audit-resource-filter"
            type="text"
            value={resourceFilter}
            onChange={(e) => {
              setCursor(undefined);
              setResourceFilter(e.target.value);
            }}
            placeholder="e.g. USER"
            className="w-full rounded-md border border-border bg-surface px-3 py-1.5 text-sm"
          />
        </div>
      </div>

      {auditQuery.isLoading ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-sm text-text-muted">
          Loading audit events...
        </div>
      ) : null}

      {auditQuery.isError ? (
        <div
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger-bg p-5 text-sm text-danger"
        >
          {auditQuery.error.message}
        </div>
      ) : null}

      {auditQuery.data && auditQuery.data.items.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-sm text-text-muted">
          No audit events match the selected filters.
        </div>
      ) : null}

      {auditQuery.data && auditQuery.data.items.length > 0 ? (
        <div className="rounded-xl border border-border bg-surface overflow-x-auto shadow-sm">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="border-b border-border bg-surface-elevated text-xs uppercase tracking-wide text-text-muted">
                <th className="px-4 py-3 font-medium">Occurred</th>
                <th className="px-4 py-3 font-medium">Action</th>
                <th className="px-4 py-3 font-medium">Actor</th>
                <th className="px-4 py-3 font-medium">Resource</th>
                <th className="px-4 py-3 font-medium">Request ID</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {auditQuery.data.items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 whitespace-nowrap text-xs text-text-muted">
                    {new Date(item.occurredAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{item.action}</td>
                  <td className="px-4 py-3 text-xs">{item.actorEmail ?? "System"}</td>
                  <td className="px-4 py-3 text-xs">
                    {item.resourceType}
                    {item.resourceId ? ` (${item.resourceId.slice(0, 8)})` : ""}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-text-muted">
                    {item.requestId ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex items-center justify-between px-4 py-3 border-t border-border">
            <button
              type="button"
              disabled={!cursor}
              onClick={() => setCursor(undefined)}
              className="rounded-md border border-border px-3 py-1.5 text-xs font-medium disabled:opacity-40"
            >
              First page
            </button>
            <button
              type="button"
              disabled={!auditQuery.data.nextCursor}
              onClick={() => {
                if (auditQuery.data.nextCursor) {
                  setCursor(auditQuery.data.nextCursor);
                }
              }}
              className="rounded-md border border-border px-3 py-1.5 text-xs font-medium disabled:opacity-40"
            >
              Next page
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
