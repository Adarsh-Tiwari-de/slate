import { z } from "zod";
import { PaginationQuerySchema } from "./common.js";

export const ComponentHealthStatusSchema = z.object({
  status: z.enum(["healthy", "unhealthy"]),
  latencyMs: z.number().nonnegative().nullable(),
});

export const SystemHealthDataSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  checkedAt: z.string().datetime(),
  uptimeSeconds: z.number().nonnegative(),
  services: z.object({
    postgres: ComponentHealthStatusSchema,
    redis: ComponentHealthStatusSchema,
  }),
});
export type SystemHealthData = z.infer<typeof SystemHealthDataSchema>;

export const AuditEventsQuerySchema = PaginationQuerySchema.extend({
  action: z.string().trim().min(1).max(120).optional(),
  resourceType: z.string().trim().min(1).max(80).optional(),
  actorUserId: z.string().uuid().optional(),
});
export type AuditEventsQuery = z.infer<typeof AuditEventsQuerySchema>;

export const AuditEventDtoSchema = z.object({
  id: z.string().uuid(),
  actorUserId: z.string().uuid().nullable(),
  actorEmail: z.string().email().nullable(),
  actorDisplayName: z.string().nullable(),
  action: z.string(),
  resourceType: z.string(),
  resourceId: z.string().uuid().nullable(),
  occurredAt: z.string().datetime(),
  requestId: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()),
});
export type AuditEventDto = z.infer<typeof AuditEventDtoSchema>;

export const AuditEventsListDataSchema = z.object({
  items: z.array(AuditEventDtoSchema),
  nextCursor: z.string().uuid().nullable(),
});
export type AuditEventsListData = z.infer<typeof AuditEventsListDataSchema>;
