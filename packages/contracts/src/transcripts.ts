import { z } from "zod";

export const TranscriptSourceSchema = z.enum(["MACHINE", "TEACHER_EDIT", "REPROCESS", "IMPORT"]);
export type TranscriptSource = z.infer<typeof TranscriptSourceSchema>;

export const TranscriptVersionStatusSchema = z.enum(["DRAFT", "CURRENT", "SUPERSEDED"]);
export type TranscriptVersionStatus = z.infer<typeof TranscriptVersionStatusSchema>;

export const TranscriptLanguageModeSchema = z.enum([
  "HINDI",
  "ENGLISH",
  "HINGLISH",
  "MIXED",
  "UNKNOWN",
]);
export type TranscriptLanguageMode = z.infer<typeof TranscriptLanguageModeSchema>;

export const TranscriptSpeakerKindSchema = z.enum(["TEACHER", "STUDENT", "UNKNOWN", "OTHER"]);
export type TranscriptSpeakerKind = z.infer<typeof TranscriptSpeakerKindSchema>;

export const TranscriptSpeakerDtoSchema = z.object({
  id: z.string().uuid(),
  providerLabel: z.string().nullable(),
  displayLabel: z.string(),
  speakerKind: TranscriptSpeakerKindSchema,
  isPrimaryTeacher: z.boolean(),
  referenceMatchMethod: z.string().nullable(),
});
export type TranscriptSpeakerDto = z.infer<typeof TranscriptSpeakerDtoSchema>;

export const TranscriptSegmentDtoSchema = z.object({
  id: z.string().uuid(),
  sequenceNumber: z.number().int().nonnegative(),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  text: z.string(),
  languageCode: z.string().nullable(),
  speakerId: z.string().uuid().nullable(),
  confidence: z.number().nullable(),
  isEdited: z.boolean(),
  overlapGroup: z.string().nullable(),
});
export type TranscriptSegmentDto = z.infer<typeof TranscriptSegmentDtoSchema>;

export const TranscriptVersionSummaryDtoSchema = z.object({
  id: z.string().uuid(),
  lectureId: z.string().uuid(),
  versionNumber: z.number().int().positive(),
  source: TranscriptSourceSchema,
  status: TranscriptVersionStatusSchema,
  languageDetected: z.array(z.string()),
  languageMode: TranscriptLanguageModeSchema,
  providerId: z.string().nullable(),
  modelId: z.string().nullable(),
  processingRunId: z.string().uuid().nullable(),
  createdByUserId: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
});
export type TranscriptVersionSummaryDto = z.infer<typeof TranscriptVersionSummaryDtoSchema>;

export const TranscriptDetailDtoSchema = z.object({
  lectureId: z.string().uuid(),
  version: TranscriptVersionSummaryDtoSchema,
  speakers: z.array(TranscriptSpeakerDtoSchema),
  segments: z.array(TranscriptSegmentDtoSchema),
});
export type TranscriptDetailDto = z.infer<typeof TranscriptDetailDtoSchema>;

export const CreateTranscriptVersionRequestSchema = z.object({
  baseVersionId: z.string().uuid(),
  makeCurrent: z.boolean().default(true),
  segments: z
    .array(
      z.object({
        segmentId: z.string().uuid().optional(),
        startMs: z.number().int().nonnegative(),
        endMs: z.number().int().nonnegative(),
        text: z.string().trim().min(1, "Segment text cannot be empty.").max(10000),
        speakerId: z.string().uuid().nullable(),
        languageCode: z.string().trim().max(16).nullable().optional(),
      }),
    )
    .optional(),
});
export type CreateTranscriptVersionRequest = z.infer<typeof CreateTranscriptVersionRequestSchema>;

export const UpdateTranscriptSegmentRequestSchema = z
  .object({
    ifMatchVersion: z.number().int().positive(),
    text: z.string().trim().min(1, "Segment text cannot be empty.").max(10000).optional(),
    speakerId: z.string().uuid().nullable().optional(),
    startMs: z.number().int().nonnegative().optional(),
    endMs: z.number().int().nonnegative().optional(),
    languageCode: z.string().trim().max(16).nullable().optional(),
  })
  .refine(
    (v) =>
      v.text !== undefined ||
      v.speakerId !== undefined ||
      v.startMs !== undefined ||
      v.endMs !== undefined ||
      v.languageCode !== undefined,
    { message: "At least one segment field must be provided." },
  );
export type UpdateTranscriptSegmentRequest = z.infer<typeof UpdateTranscriptSegmentRequestSchema>;

export const UpdateTranscriptSpeakerRequestSchema = z
  .object({
    ifMatchVersion: z.number().int().positive(),
    displayLabel: z.string().trim().min(1, "Speaker label is required.").max(120).optional(),
    speakerKind: TranscriptSpeakerKindSchema.optional(),
    isPrimaryTeacher: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.displayLabel !== undefined ||
      v.speakerKind !== undefined ||
      v.isPrimaryTeacher !== undefined,
    { message: "At least one speaker field must be updated." },
  );
export type UpdateTranscriptSpeakerRequest = z.infer<typeof UpdateTranscriptSpeakerRequestSchema>;

export const TranscriptVersionListResponseSchema = z.object({
  items: z.array(TranscriptVersionSummaryDtoSchema),
});
export type TranscriptVersionListResponse = z.infer<typeof TranscriptVersionListResponseSchema>;
