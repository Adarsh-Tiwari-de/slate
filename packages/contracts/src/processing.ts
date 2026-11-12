import { z } from "zod";
import { LectureProcessingStatusSchema } from "./common.js";

export const LECTURE_PROCESSING_QUEUE_NAME = "lecture-processing";
export const OUTBOX_EVENT_PROCESSING_REQUESTED = "LECTURE_PROCESSING_REQUESTED";

export function buildLectureProgressChannel(queuePrefix: string, lectureId: string): string {
  return `${queuePrefix}:lecture:${lectureId}:events`;
}

export const ProcessingRunStatusSchema = z.enum([
  "QUEUED",
  "RUNNING",
  "SUCCEEDED",
  "FAILED",
  "CANCELLED",
]);
export type ProcessingRunStatus = z.infer<typeof ProcessingRunStatusSchema>;

export const ProcessingTriggerTypeSchema = z.enum([
  "INITIAL_UPLOAD",
  "RETRY",
  "REPROCESS_ALL",
  "REPROCESS_NOTES",
]);
export type ProcessingTriggerType = z.infer<typeof ProcessingTriggerTypeSchema>;

export const ProcessingRunDtoSchema = z.object({
  id: z.string().uuid(),
  lectureId: z.string().uuid(),
  triggerType: ProcessingTriggerTypeSchema,
  status: ProcessingRunStatusSchema,
  currentStage: LectureProcessingStatusSchema,
  progressPercent: z.number().int().min(0).max(100).nullable(),
  stageMessage: z.string().nullable(),
  attemptCount: z.number().int().nonnegative(),
  startedAt: z.string().datetime().nullable(),
  finishedAt: z.string().datetime().nullable(),
  errorCode: z.string().nullable(),
  safeErrorMessage: z.string().nullable(),
  createdByUserId: z.string().uuid(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type ProcessingRunDto = z.infer<typeof ProcessingRunDtoSchema>;

export const LectureProcessingStateDtoSchema = z.object({
  lectureId: z.string().uuid(),
  processingStatus: LectureProcessingStatusSchema,
  latestRun: ProcessingRunDtoSchema.nullable(),
  runs: z.array(ProcessingRunDtoSchema),
});
export type LectureProcessingStateDto = z.infer<typeof LectureProcessingStateDtoSchema>;

export const RetryLectureProcessingRequestSchema = z
  .object({
    scope: z.enum(["ALL", "NOTES_ONLY"]).default("ALL"),
  })
  .default({ scope: "ALL" });
export type RetryLectureProcessingRequest = z.infer<typeof RetryLectureProcessingRequestSchema>;

export const LectureProcessingJobPayloadSchema = z.object({
  outboxEventId: z.string().uuid(),
  lectureId: z.string().uuid(),
  runId: z.string().uuid(),
  triggerType: ProcessingTriggerTypeSchema,
  requestedByUserId: z.string().uuid(),
});
export type LectureProcessingJobPayload = z.infer<typeof LectureProcessingJobPayloadSchema>;

export const ProcessingProgressEventSchema = z.object({
  lectureId: z.string().uuid(),
  runId: z.string().uuid(),
  processingStatus: LectureProcessingStatusSchema,
  runStatus: ProcessingRunStatusSchema,
  currentStage: LectureProcessingStatusSchema,
  progressPercent: z.number().int().min(0).max(100).nullable(),
  stageMessage: z.string().nullable(),
  attemptCount: z.number().int().nonnegative(),
  errorCode: z.string().nullable(),
  safeErrorMessage: z.string().nullable(),
  timestamp: z.string().datetime(),
});
export type ProcessingProgressEvent = z.infer<typeof ProcessingProgressEventSchema>;

export const AdminJobsListQuerySchema = z.object({
  status: ProcessingRunStatusSchema.optional(),
  lectureId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type AdminJobsListQuery = z.infer<typeof AdminJobsListQuerySchema>;

export const AdminJobSummaryDtoSchema = ProcessingRunDtoSchema.extend({
  lectureTitle: z.string(),
  lectureProcessingStatus: LectureProcessingStatusSchema,
  subjectCode: z.string(),
  subjectTitle: z.string(),
  ownerTeacherName: z.string(),
});
export type AdminJobSummaryDto = z.infer<typeof AdminJobSummaryDtoSchema>;
