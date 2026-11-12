import type {
  CreateProviderConfigRequest,
  ProviderConfigDto,
  ProviderTestResultDto,
  ProviderType,
} from "@slate/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FlaskConical, KeyRound, Plus, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { StatusBadge } from "../components/StatusBadge";
import {
  createAdminProvider,
  listAdminProviders,
  testAdminProvider,
  updateAdminProvider,
} from "../lib/admin-providers-notifications-api";
import type { ApiClientError } from "../lib/api-client";

const PROVIDER_TYPES: readonly ProviderType[] = [
  "AUDIO_PREPROCESSING",
  "STT",
  "DIARIZATION",
  "LLM",
];

function toneForTestStatus(status: "PASS" | "FAIL" | null): "success" | "danger" | "neutral" {
  if (status === "PASS") return "success";
  if (status === "FAIL") return "danger";
  return "neutral";
}

function formatConfigurationSummary(config: Record<string, unknown>): string {
  const entries = Object.entries(config);
  if (entries.length === 0) return "No extra parameters";
  return entries.map(([key, value]) => `${key}=${JSON.stringify(value)}`).join(", ");
}

export function AdminProvidersPage() {
  const queryClient = useQueryClient();
  const [providerType, setProviderType] = useState<ProviderType>("STT");
  const [providerId, setProviderId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [secretReference, setSecretReference] = useState("");
  const [configurationText, setConfigurationText] = useState("{}");
  const [isEnabled, setIsEnabled] = useState(true);
  const [isDefault, setIsDefault] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [lastTestBanner, setLastTestBanner] = useState<ProviderTestResultDto | null>(null);

  const providersQuery = useQuery<{ items: ProviderConfigDto[] }, ApiClientError>({
    queryKey: ["admin", "providers"],
    queryFn: ({ signal }) => listAdminProviders(signal),
  });

  const createMutation = useMutation<
    ProviderConfigDto,
    ApiClientError,
    CreateProviderConfigRequest
  >({
    mutationFn: (payload) => createAdminProvider(payload),
    onSuccess: async () => {
      setProviderId("");
      setDisplayName("");
      setSecretReference("");
      setConfigurationText("{}");
      setIsEnabled(true);
      setIsDefault(false);
      setFormError(null);
      await queryClient.invalidateQueries({ queryKey: ["admin", "providers"] });
    },
    onError: (err) => {
      setFormError(err.message);
    },
  });

  const updateMutation = useMutation<
    ProviderConfigDto,
    ApiClientError,
    { id: string; body: { isEnabled?: boolean; isDefault?: boolean } }
  >({
    mutationFn: ({ id, body }) => updateAdminProvider(id, body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["admin", "providers"] });
    },
  });

  const testMutation = useMutation<ProviderTestResultDto, ApiClientError, string>({
    mutationFn: (id) => testAdminProvider(id),
    onSuccess: async (result) => {
      setLastTestBanner(result);
      await queryClient.invalidateQueries({ queryKey: ["admin", "providers"] });
    },
  });

  function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    let parsedConfig: Record<string, unknown>;
    try {
      const candidate: unknown = JSON.parse(configurationText.trim() || "{}");
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
        setFormError("Configuration JSON must be a JSON object.");
        return;
      }
      parsedConfig = candidate as Record<string, unknown>;
    } catch {
      setFormError("Configuration JSON is invalid.");
      return;
    }

    const trimmedRef = secretReference.trim();
    createMutation.mutate({
      providerType,
      providerId: providerId.trim(),
      displayName: displayName.trim(),
      isEnabled,
      isDefault,
      configurationJson: parsedConfig,
      secretReference: trimmedRef.length > 0 ? trimmedRef : null,
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">AI &amp; Processing Providers</h1>
          <p className="text-sm text-text-muted mt-1">
            Configure audio preprocessing, speech-to-text, diarization, and LLM providers using
            environment variable references rather than stored credentials.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text-muted">
          <ShieldCheck className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
          <span>Raw secrets are never saved or displayed</span>
        </div>
      </div>

      {lastTestBanner && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-sm flex flex-wrap items-center justify-between gap-2 ${
            lastTestBanner.status === "PASS"
              ? "border-success/30 bg-success-bg text-success"
              : "border-danger/30 bg-danger-bg text-danger"
          }`}
        >
          <span>
            <strong>
              {lastTestBanner.providerId} ({lastTestBanner.providerType}): {lastTestBanner.status}
            </strong>{" "}
            — {lastTestBanner.message}
          </span>
          <span className="text-xs opacity-80">
            {new Date(lastTestBanner.testedAt).toLocaleString()}
          </span>
        </div>
      )}

      {(updateMutation.isError || testMutation.isError) && (
        <div
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger"
        >
          {updateMutation.error?.message ?? testMutation.error?.message}
        </div>
      )}

      <section
        aria-labelledby="add-provider-heading"
        className="rounded-xl border border-border bg-surface p-5 shadow-sm space-y-4"
      >
        <div className="flex items-center gap-2">
          <Plus className="h-4 w-4 text-primary" aria-hidden="true" />
          <h2 id="add-provider-heading" className="text-base font-semibold">
            Register Provider Configuration
          </h2>
        </div>

        {formError && (
          <div
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger"
          >
            {formError}
          </div>
        )}

        <form onSubmit={handleCreateSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="provider-type" className="block text-xs font-medium text-text-muted">
              Provider Type
            </label>
            <select
              id="provider-type"
              value={providerType}
              onChange={(e) => setProviderType(e.target.value as ProviderType)}
              className="mt-1 w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm"
            >
              {PROVIDER_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="provider-id" className="block text-xs font-medium text-text-muted">
              Provider ID
            </label>
            <input
              id="provider-id"
              type="text"
              required
              placeholder="e.g. openai-whisper"
              value={providerId}
              onChange={(e) => setProviderId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="provider-display-name"
              className="block text-xs font-medium text-text-muted"
            >
              Display Name
            </label>
            <input
              id="provider-display-name"
              type="text"
              required
              placeholder="e.g. OpenAI Whisper STT"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="provider-secret-ref"
              className="block text-xs font-medium text-text-muted"
            >
              Secret Environment Variable Reference (optional)
            </label>
            <input
              id="provider-secret-ref"
              type="text"
              placeholder="e.g. OPENAI_API_KEY"
              value={secretReference}
              onChange={(e) => setSecretReference(e.target.value)}
              className="mt-1 w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm font-mono"
            />
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="provider-config-json"
              className="block text-xs font-medium text-text-muted"
            >
              Non-Secret Configuration JSON
            </label>
            <textarea
              id="provider-config-json"
              rows={2}
              value={configurationText}
              onChange={(e) => setConfigurationText(e.target.value)}
              className="mt-1 w-full rounded-lg border border-border bg-bg px-3 py-2 text-xs font-mono"
            />
          </div>

          <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-5">
              <label className="inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={isEnabled}
                  onChange={(e) => setIsEnabled(e.target.checked)}
                />
                <span>Enabled</span>
              </label>
              <label className="inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={isDefault}
                  onChange={(e) => setIsDefault(e.target.checked)}
                />
                <span>Set as default for this type</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={createMutation.isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-fg hover:opacity-90 disabled:opacity-60"
            >
              {createMutation.isPending ? "Saving..." : "Add provider"}
            </button>
          </div>
        </form>
      </section>

      {providersQuery.isLoading ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-sm text-text-muted">
          Loading provider configurations...
        </div>
      ) : providersQuery.isError ? (
        <div
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger-bg p-5 text-sm text-danger"
        >
          {providersQuery.error.message}
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-surface shadow-sm overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="border-b border-border bg-bg/50 text-xs text-text-muted uppercase">
                <th className="py-3 px-4 font-medium">Provider</th>
                <th className="py-3 px-4 font-medium">Type &amp; State</th>
                <th className="py-3 px-4 font-medium">Secret Reference</th>
                <th className="py-3 px-4 font-medium">Parameters</th>
                <th className="py-3 px-4 font-medium">Last Check</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {providersQuery.data?.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-text-muted">
                    No providers configured yet.
                  </td>
                </tr>
              ) : (
                providersQuery.data?.items.map((provider) => (
                  <tr key={provider.id} className="hover:bg-bg/40 align-top">
                    <td className="py-3 px-4">
                      <div className="font-medium text-text">{provider.displayName}</div>
                      <div className="text-xs font-mono text-text-muted">{provider.providerId}</div>
                    </td>
                    <td className="py-3 px-4 space-y-1">
                      <div className="flex flex-wrap gap-1.5">
                        <StatusBadge tone="info">{provider.providerType}</StatusBadge>
                        <StatusBadge tone={provider.isEnabled ? "success" : "neutral"}>
                          {provider.isEnabled ? "Enabled" : "Disabled"}
                        </StatusBadge>
                        {provider.isDefault && <StatusBadge tone="warning">Default</StatusBadge>}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      {provider.secretReference ? (
                        <div className="space-y-1">
                          <div className="inline-flex items-center gap-1.5 font-mono text-xs text-text">
                            <KeyRound className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
                            <span>{provider.secretReference}</span>
                          </div>
                          <div>
                            <StatusBadge tone={provider.secretConfigured ? "success" : "warning"}>
                              {provider.secretConfigured ? "Env configured" : "Env missing"}
                            </StatusBadge>
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-text-muted">Local / No secret ref</span>
                      )}
                    </td>
                    <td className="py-3 px-4 max-w-xs text-xs text-text-muted font-mono break-all">
                      {formatConfigurationSummary(provider.configurationJson)}
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      <div className="space-y-1">
                        <StatusBadge tone={toneForTestStatus(provider.lastTestStatus)}>
                          {provider.lastTestStatus ?? "Untested"}
                        </StatusBadge>
                        {provider.lastTestMessage && (
                          <div className="text-xs text-text-muted">{provider.lastTestMessage}</div>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          disabled={testMutation.isPending}
                          onClick={() => testMutation.mutate(provider.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-xs font-medium hover:bg-bg disabled:opacity-60"
                        >
                          <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Test connectivity</span>
                        </button>
                        <button
                          type="button"
                          disabled={updateMutation.isPending}
                          onClick={() =>
                            updateMutation.mutate({
                              id: provider.id,
                              body: { isEnabled: !provider.isEnabled },
                            })
                          }
                          className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium hover:bg-bg disabled:opacity-60"
                        >
                          {provider.isEnabled ? "Disable" : "Enable"}
                        </button>
                        {!provider.isDefault && (
                          <button
                            type="button"
                            disabled={updateMutation.isPending}
                            onClick={() =>
                              updateMutation.mutate({
                                id: provider.id,
                                body: { isDefault: true },
                              })
                            }
                            className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium hover:bg-bg disabled:opacity-60"
                          >
                            Make default
                          </button>
                        )}
                      </div>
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
