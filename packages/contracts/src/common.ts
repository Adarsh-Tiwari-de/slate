import { z } from "zod";

export const UserRoleSchema = z.enum(["ADMIN", "TEACHER", "STUDENT"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const UserStatusSchema = z.enum(["ACTIVE", "INVITED", "DISABLED"]);
export type UserStatus = z.infer<typeof UserStatusSchema>;

export const LectureProcessingStatusSchema = z.enum([
  "UPLOADED",
  "QUEUED",
  "PREPROCESSING",
  "TRANSCRIBING",
  "DIARIZING",
  "GENERATING_NOTES",
  "REVIEW_REQUIRED",
  "FAILED",
  "CANCELLED",
  "COMPLETED",
]);
export type LectureProcessingStatus = z.infer<typeof LectureProcessingStatusSchema>;

export const LecturePublicationStatusSchema = z.enum([
  "DRAFT",
  "UNPUBLISHED",
  "PUBLISHED",
  "TRASHED",
]);
export type LecturePublicationStatus = z.infer<typeof LecturePublicationStatusSchema>;

export const ApiErrorCodeSchema = z.enum([
  "VALIDATION_ERROR",
  "UNAUTHORIZED",
  "INVALID_CREDENTIALS",
  "ACCOUNT_DISABLED",
  "PASSWORD_CHANGE_REQUIRED",
  "FORBIDDEN",
  "CSRF_INVALID",
  "NOT_FOUND",
  "CONFLICT",
  "VERSION_CONFLICT",
  "FILE_TOO_LARGE",
  "UNSUPPORTED_MEDIA_TYPE",
  "UNPROCESSABLE_ENTITY",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
  "DEPENDENCY_UNAVAILABLE",
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ResponseMetaSchema = z.object({
  requestId: z.string().min(1),
});

export const ApiErrorEnvelopeSchema = z.object({
  error: z.object({
    code: ApiErrorCodeSchema,
    message: z.string().min(1),
    fields: z.record(z.string(), z.string()).optional(),
    requestId: z.string().min(1),
  }),
});
export type ApiErrorEnvelope = z.infer<typeof ApiErrorEnvelopeSchema>;

export function createApiSuccessSchema<T extends z.ZodTypeAny>(dataSchema: T) {
  return z.object({
    data: dataSchema,
    meta: ResponseMetaSchema,
  });
}

export const PaginationQuerySchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export const PublicHealthDataSchema = z.object({
  status: z.enum(["ok", "degraded"]),
});
export type PublicHealthData = z.infer<typeof PublicHealthDataSchema>;
