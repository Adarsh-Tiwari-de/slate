import type { SystemHealthData } from "@slate/contracts";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest, type ApiClientError } from "../lib/api-client";

export function AdminHealthPage() {
  const healthQuery = useQuery<SystemHealthData, ApiClientError>({
    queryKey: ["admin", "system-health"],
    queryFn: ({ signal }) =>
      apiRequest<SystemHealthData>("/api/v1/admin/system/health", { signal }),
    retry: false,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">System health</h1>
          <p className="text-sm text-text-muted mt-1">
            Live infrastructure readiness for PostgreSQL and Redis.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void healthQuery.refetch()}
          disabled={healthQuery.isFetching}
          className="inline-flex items-center gap-2 rounded-md border border-border bg-surface px-3.5 py-2 text-sm font-medium hover:bg-surface-elevated disabled:opacity-60"
        >
          <RefreshCw
            className={`h-4 w-4 ${healthQuery.isFetching ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </button>
      </div>

      {healthQuery.isLoading ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-sm text-text-muted">
          Checking infrastructure dependencies...
        </div>
      ) : null}

      {healthQuery.isError ? (
        <div
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger-bg p-5 text-sm text-danger"
        >
          {healthQuery.error.message}
        </div>
      ) : null}

      {healthQuery.data ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
            <div className="text-xs uppercase tracking-wide text-text-muted">Overall</div>
            <div className="mt-2">
              <StatusBadge tone={healthQuery.data.status === "ok" ? "success" : "danger"}>
                {healthQuery.data.status === "ok" ? "Operational" : "Degraded"}
              </StatusBadge>
            </div>
            <div className="mt-3 text-xs text-text-muted">
              API uptime: {healthQuery.data.uptimeSeconds}s
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
            <div className="text-xs uppercase tracking-wide text-text-muted">PostgreSQL</div>
            <div className="mt-2">
              <StatusBadge
                tone={
                  healthQuery.data.services.postgres.status === "healthy" ? "success" : "danger"
                }
              >
                {healthQuery.data.services.postgres.status}
              </StatusBadge>
            </div>
            <div className="mt-3 text-xs text-text-muted">
              Latency:{" "}
              {healthQuery.data.services.postgres.latencyMs !== null
                ? `${healthQuery.data.services.postgres.latencyMs} ms`
                : "Unavailable"}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
            <div className="text-xs uppercase tracking-wide text-text-muted">Redis</div>
            <div className="mt-2">
              <StatusBadge
                tone={healthQuery.data.services.redis.status === "healthy" ? "success" : "danger"}
              >
                {healthQuery.data.services.redis.status}
              </StatusBadge>
            </div>
            <div className="mt-3 text-xs text-text-muted">
              Latency:{" "}
              {healthQuery.data.services.redis.latencyMs !== null
                ? `${healthQuery.data.services.redis.latencyMs} ms`
                : "Unavailable"}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
