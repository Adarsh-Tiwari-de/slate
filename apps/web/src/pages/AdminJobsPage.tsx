import type {
  AdminJobSummaryDto,
  LectureProcessingStateDto,
  ProcessingRunStatus,
} from "@slate/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest, type ApiClientError } from "../lib/api-client";

const STATUS_FILTERS: readonly (ProcessingRunStatus | "ALL")[] = [
  "ALL",
  "QUEUED",
  "RUNNING",
  "SUCCEEDED",
  "FAILED",
  "CANCELLED",
];

function toneForRunStatus(
  status: ProcessingRunStatus,
): "info" | "success" | "danger" | "warning" | "neutral" {
  if (status === "SUCCEEDED") return "success";
  if (status === "FAILED") return "danger";
  if (status === "CANCELLED") return "warning";
  return "info";
}

export function AdminJobsPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<ProcessingRunStatus | "ALL">("ALL");

  const jobsQuery = useQuery<{ items: AdminJobSummaryDto[] }, ApiClientError>({
    queryKey: ["admin", "jobs", statusFilter],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (statusFilter !== "ALL") {
        params.set("status", statusFilter);
      }
      params.set("limit", "50");
      return apiRequest<{ items: AdminJobSummaryDto[] }>(
        `/api/v1/admin/jobs?${params.toString()}`,
        { signal },
      );
    },
    refetchInterval: 5000,
  });

  const retryMutation = useMutation<LectureProcessingStateDto, ApiClientError, string>({
    mutationFn: (runId) =>
      apiRequest<LectureProcessingStateDto>(`/api/v1/admin/jobs/${runId}/retry`, {
        method: "POST",
        body: {},
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["admin", "jobs"] });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Processing Jobs</h1>
          <p className="text-sm text-text-muted mt-1">
            Monitor BullMQ lecture processing runs, failures, and retries across all subjects.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="job-status-filter" className="text-xs font-medium text-text-muted">
            Status
          </label>
          <select
            id="job-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ProcessingRunStatus | "ALL")}
            className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm"
          >
            {STATUS_FILTERS.map((opt) => (
              <option key={opt} value={opt}>
                {opt === "ALL" ? "All runs" : opt}
              </option>
            ))}
          </select>
        </div>
      </div>

      {retryMutation.isError && (
        <div
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger"
        >
          {retryMutation.error.message}
        </div>
      )}

      {jobsQuery.isLoading ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-sm text-text-muted">
          Loading processing queue...
        </div>
      ) : jobsQuery.isError ? (
        <div
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger-bg p-5 text-sm text-danger"
        >
          {jobsQuery.error.message}
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-surface shadow-sm overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="border-b border-border bg-bg/50 text-xs text-text-muted uppercase">
                <th className="py-3 px-4 font-medium">Lecture</th>
                <th className="py-3 px-4 font-medium">Stage & Progress</th>
                <th className="py-3 px-4 font-medium">Run Status</th>
                <th className="py-3 px-4 font-medium">Attempts</th>
                <th className="py-3 px-4 font-medium">Error / Message</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {jobsQuery.data?.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-text-muted">
                    No processing jobs found for the selected filter.
                  </td>
                </tr>
              ) : (
                jobsQuery.data?.items.map((job) => (
                  <tr key={job.id} className="hover:bg-bg/40">
                    <td className="py-3 px-4">
                      <Link
                        to={`/lectures/${job.lectureId}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {job.lectureTitle}
                      </Link>
                      <div className="text-xs text-text-muted">
                        {job.subjectCode} · {job.ownerTeacherName}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium">{job.currentStage}</div>
                      {job.progressPercent !== null && (
                        <div className="text-xs text-text-muted">{job.progressPercent}%</div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge tone={toneForRunStatus(job.status)}>{job.status}</StatusBadge>
                    </td>
                    <td className="py-3 px-4">{job.attemptCount}</td>
                    <td className="py-3 px-4 max-w-xs">
                      <div className="truncate text-xs text-text-muted">
                        {job.safeErrorMessage ?? job.stageMessage ?? "—"}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {(job.status === "FAILED" || job.status === "CANCELLED") && (
                        <button
                          type="button"
                          disabled={retryMutation.isPending}
                          onClick={() => retryMutation.mutate(job.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-xs font-medium hover:bg-bg disabled:opacity-60"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          Retry job
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
