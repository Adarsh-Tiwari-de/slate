import type { AuditEventsListData, AuditEventsQuery } from "@slate/contracts";

export interface RecordAuditEventInput {
  actorUserId: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}

export interface AuditStore {
  append(input: RecordAuditEventInput): Promise<void>;
  list(query: AuditEventsQuery): Promise<AuditEventsListData>;
}

const FORBIDDEN_METADATA_KEY_RE =
  /password|secret|token|cookie|authorization|credential|apikey|api_key|privatekey/i;

export function sanitizeAuditMetadata(
  metadata: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!metadata) {
    return {};
  }
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (FORBIDDEN_METADATA_KEY_RE.test(key)) {
      clean[key] = "[REDACTED]";
    } else if (
      value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      !(value instanceof Date)
    ) {
      clean[key] = sanitizeAuditMetadata(value as Record<string, unknown>);
    } else {
      clean[key] = value;
    }
  }
  return clean;
}

export class AuditService {
  constructor(private readonly store: AuditStore) {}

  async record(input: RecordAuditEventInput): Promise<void> {
    await this.store.append({
      ...input,
      metadata: sanitizeAuditMetadata(input.metadata),
    });
  }

  async listEvents(query: AuditEventsQuery): Promise<AuditEventsListData> {
    return this.store.list(query);
  }
}
