import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type {
  CreateProviderConfigRequest,
  NotificationDto,
  NotificationsListDto,
  ProviderConfigDto,
  ProviderTestResultDto,
  ProviderType,
  UpdateProviderConfigRequest,
} from "@slate/contracts";
import { canAccessAdminArea, isActorOperational } from "@slate/domain";
import { AppError } from "../lib/errors.js";
import type { AuthenticatedUser } from "../types/express.d.ts";
import type { AuditService } from "./audit-service.js";
import type { RequestClientMeta } from "./auth-service.js";

const execFileAsync = promisify(execFile);

export interface StoredProviderConfigRecord {
  id: string;
  providerType: ProviderType;
  providerId: string;
  displayName: string;
  isEnabled: boolean;
  isDefault: boolean;
  configurationJson: Record<string, unknown>;
  secretReference: string | null;
  lastTestedAt: Date | null;
  lastTestStatus: "PASS" | "FAIL" | null;
  lastTestMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProvidersNotificationsStore {
  listProviders(): Promise<StoredProviderConfigRecord[]>;
  findProviderById(id: string): Promise<StoredProviderConfigRecord | null>;
  createProvider(input: CreateProviderConfigRequest): Promise<StoredProviderConfigRecord>;
  updateProvider(
    id: string,
    input: UpdateProviderConfigRequest,
  ): Promise<StoredProviderConfigRecord | null>;
  recordProviderTestResult(input: {
    id: string;
    testedAt: Date;
    status: "PASS" | "FAIL";
    message: string;
  }): Promise<StoredProviderConfigRecord | null>;
  listNotificationsForUser(
    userId: string,
    options?: { unreadOnly?: boolean; limit?: number },
  ): Promise<{ items: NotificationDto[]; unreadCount: number }>;
  markNotificationRead(
    userId: string,
    notificationId: string,
    readAt: Date,
  ): Promise<NotificationDto | null>;
  markAllNotificationsRead(userId: string, readAt: Date): Promise<number>;
}

export interface ProviderTestEnvironment {
  env: Record<string, string | undefined>;
  ffmpegPath: string;
  whisperCliPath: string;
  openaiBaseUrl: string;
  diarizationServiceUrl?: string;
  ollamaBaseUrl: string;
  probeUrl?: (url: string, init?: RequestInit) => Promise<{ ok: boolean; status: number }>;
  probeBinary?: (bin: string) => Promise<string>;
}

function toProviderConfigDto(
  row: StoredProviderConfigRecord,
  env: Record<string, string | undefined>,
): ProviderConfigDto {
  const secretConfigured = Boolean(row.secretReference && env[row.secretReference]?.trim());
  return {
    id: row.id,
    providerType: row.providerType,
    providerId: row.providerId,
    displayName: row.displayName,
    isEnabled: row.isEnabled,
    isDefault: row.isDefault,
    configurationJson: row.configurationJson,
    secretReference: row.secretReference,
    secretConfigured,
    lastTestedAt: row.lastTestedAt ? row.lastTestedAt.toISOString() : null,
    lastTestStatus: row.lastTestStatus,
    lastTestMessage: row.lastTestMessage,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class ProvidersNotificationsService {
  constructor(
    private readonly store: ProvidersNotificationsStore,
    private readonly auditService: AuditService,
    private readonly runtime: ProviderTestEnvironment,
  ) {}

  async listProviders(actor: AuthenticatedUser): Promise<ProviderConfigDto[]> {
    if (!canAccessAdminArea(actor)) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Only administrators can inspect provider configurations.",
      });
    }
    const rows = await this.store.listProviders();
    return rows.map((row) => toProviderConfigDto(row, this.runtime.env));
  }

  async createProvider(
    actor: AuthenticatedUser,
    payload: CreateProviderConfigRequest,
    meta: RequestClientMeta,
  ): Promise<ProviderConfigDto> {
    if (!canAccessAdminArea(actor)) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Only administrators can create provider configurations.",
      });
    }

    const created = await this.store.createProvider(payload);

    await this.auditService.record({
      actorUserId: actor.id,
      action: "PROVIDER_CONFIG_CREATED",
      resourceType: "provider_config",
      resourceId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        providerType: created.providerType,
        providerId: created.providerId,
        isEnabled: created.isEnabled,
        isDefault: created.isDefault,
        secretReference: created.secretReference,
      },
    });

    return toProviderConfigDto(created, this.runtime.env);
  }

  async updateProvider(
    actor: AuthenticatedUser,
    providerConfigId: string,
    payload: UpdateProviderConfigRequest,
    meta: RequestClientMeta,
  ): Promise<ProviderConfigDto> {
    if (!canAccessAdminArea(actor)) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Only administrators can modify provider configurations.",
      });
    }

    const updated = await this.store.updateProvider(providerConfigId, payload);
    if (!updated) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Provider configuration not found.",
      });
    }

    await this.auditService.record({
      actorUserId: actor.id,
      action: "PROVIDER_CONFIG_UPDATED",
      resourceType: "provider_config",
      resourceId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        providerType: updated.providerType,
        providerId: updated.providerId,
        isEnabled: updated.isEnabled,
        isDefault: updated.isDefault,
        secretReference: updated.secretReference,
      },
    });

    return toProviderConfigDto(updated, this.runtime.env);
  }

  private async runSanitizedProbe(
    provider: StoredProviderConfigRecord,
  ): Promise<{ status: "PASS" | "FAIL"; message: string }> {
    const secretRef = provider.secretReference;
    const secretVal = secretRef ? this.runtime.env[secretRef]?.trim() : undefined;

    if (secretRef && !secretVal) {
      return {
        status: "FAIL",
        message: `Secret environment variable ${secretRef} is missing or empty.`,
      };
    }

    const pid = provider.providerId.toLowerCase();
    if (pid === "mock" || pid === "noop" || pid === "none") {
      return {
        status: "PASS",
        message: "Built-in local mock/no-op provider verified cleanly.",
      };
    }

    const probeUrl =
      this.runtime.probeUrl ??
      (async (url: string, init?: RequestInit) => {
        const res = await fetch(url, {
          ...init,
          signal: AbortSignal.timeout(4000),
        });
        return { ok: res.ok, status: res.status };
      });

    const probeBinary =
      this.runtime.probeBinary ??
      (async (bin: string) => {
        const { stdout } = await execFileAsync(bin, ["-version"], { timeout: 3000 });
        return stdout.split(/\r?\n/)[0]?.trim() || `${bin} responded`;
      });

    try {
      if (pid === "ffmpeg" || pid === "whisper_cli") {
        const defaultBin = pid === "ffmpeg" ? this.runtime.ffmpegPath : this.runtime.whisperCliPath;
        const configuredBin =
          typeof provider.configurationJson.binaryPath === "string" &&
          provider.configurationJson.binaryPath.trim()
            ? provider.configurationJson.binaryPath.trim()
            : defaultBin;
        const versionLine = await probeBinary(configuredBin);
        return {
          status: "PASS",
          message: `Executable ready (${versionLine.slice(0, 80)}).`,
        };
      }

      if (pid === "openai") {
        const keyRef = secretRef ?? "OPENAI_API_KEY";
        const apiKey = this.runtime.env[keyRef]?.trim();
        if (!apiKey) {
          return {
            status: "FAIL",
            message: `Secret environment variable ${keyRef} is missing or empty.`,
          };
        }
        const rawBase =
          typeof provider.configurationJson.baseUrl === "string" &&
          provider.configurationJson.baseUrl.trim()
            ? provider.configurationJson.baseUrl.trim()
            : this.runtime.openaiBaseUrl;
        const base = rawBase.replace(/\/+$/, "");
        const res = await probeUrl(`${base}/models`, {
          method: "GET",
          headers: { Authorization: `Bearer ${apiKey}` },
        });
        return res.ok
          ? {
              status: "PASS",
              message: `OpenAI-compatible endpoint reachable (HTTP ${res.status}).`,
            }
          : { status: "FAIL", message: `Endpoint returned HTTP ${res.status}.` };
      }

      if (pid === "ollama") {
        const rawBase =
          typeof provider.configurationJson.baseUrl === "string" &&
          provider.configurationJson.baseUrl.trim()
            ? provider.configurationJson.baseUrl.trim()
            : this.runtime.ollamaBaseUrl;
        const base = rawBase.replace(/\/+$/, "");
        const res = await probeUrl(`${base}/api/tags`, { method: "GET" });
        return res.ok
          ? { status: "PASS", message: `Ollama endpoint reachable (HTTP ${res.status}).` }
          : { status: "FAIL", message: `Ollama endpoint returned HTTP ${res.status}.` };
      }

      if (pid === "pyannote_http") {
        const rawBase =
          typeof provider.configurationJson.serviceUrl === "string" &&
          provider.configurationJson.serviceUrl.trim()
            ? provider.configurationJson.serviceUrl.trim()
            : this.runtime.diarizationServiceUrl;
        if (!rawBase) {
          return {
            status: "FAIL",
            message: "Diarization serviceUrl is not configured.",
          };
        }
        const base = rawBase.replace(/\/+$/, "");
        const res = await probeUrl(`${base}/health`, { method: "GET" });
        return res.ok
          ? { status: "PASS", message: `Diarization service healthy (HTTP ${res.status}).` }
          : { status: "FAIL", message: `Diarization service returned HTTP ${res.status}.` };
      }

      return {
        status: "PASS",
        message: "Provider configuration schema and references verified.",
      };
    } catch {
      // Sanitized failure: never leak underlying headers, credentials, or stack frames.
      return {
        status: "FAIL",
        message: `Connectivity or executable probe failed for ${provider.providerId}.`,
      };
    }
  }

  async testProvider(
    actor: AuthenticatedUser,
    providerConfigId: string,
    meta: RequestClientMeta,
  ): Promise<ProviderTestResultDto> {
    if (!canAccessAdminArea(actor)) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Only administrators can test provider connectivity.",
      });
    }

    const existing = await this.store.findProviderById(providerConfigId);
    if (!existing) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Provider configuration not found.",
      });
    }

    const testedAt = new Date();
    const result = await this.runSanitizedProbe(existing);

    await this.store.recordProviderTestResult({
      id: existing.id,
      testedAt,
      status: result.status,
      message: result.message,
    });

    await this.auditService.record({
      actorUserId: actor.id,
      action: "PROVIDER_CONFIG_TESTED",
      resourceType: "provider_config",
      resourceId: existing.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        providerType: existing.providerType,
        providerId: existing.providerId,
        status: result.status,
      },
    });

    return {
      id: existing.id,
      providerId: existing.providerId,
      providerType: existing.providerType,
      status: result.status,
      testedAt: testedAt.toISOString(),
      message: result.message,
    };
  }

  async listNotifications(
    actor: AuthenticatedUser,
    options?: { unreadOnly?: boolean; limit?: number },
  ): Promise<NotificationsListDto> {
    if (!isActorOperational(actor)) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Account is not active.",
      });
    }
    return this.store.listNotificationsForUser(actor.id, options);
  }

  async markNotificationRead(
    actor: AuthenticatedUser,
    notificationId: string,
  ): Promise<NotificationDto> {
    if (!isActorOperational(actor)) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Account is not active.",
      });
    }
    const updated = await this.store.markNotificationRead(actor.id, notificationId, new Date());
    if (!updated) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Notification not found.",
      });
    }
    return updated;
  }

  async markAllNotificationsRead(actor: AuthenticatedUser): Promise<{ updatedCount: number }> {
    if (!isActorOperational(actor)) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Account is not active.",
      });
    }
    const updatedCount = await this.store.markAllNotificationsRead(actor.id, new Date());
    return { updatedCount };
  }
}
