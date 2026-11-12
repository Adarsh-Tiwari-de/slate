import { z } from "zod";
import { LectureProcessingStatusSchema, LecturePublicationStatusSchema } from "./common.js";
import { NotesDetailDtoSchema } from "./notes.js";
import { TranscriptDetailDtoSchema } from "./transcripts.js";

export const AudioLanguageHintSchema = z.enum(["AUTO", "EN", "HI", "HINGLISH"]);
export type AudioLanguageHint = z.infer<typeof AudioLanguageHintSchema>;

export const LectureAssetKindSchema = z.enum([
  "ORIGINAL_AUDIO",
  "PREPROCESSED_WAV",
  "EXPORT_PDF",
  "EXPORT_DOCX",
  "EXPORT_TXT",
]);
export type LectureAssetKind = z.infer<typeof LectureAssetKindSchema>;

export const ALLOWED_AUDIO_EXTENSIONS = [
  ".wav",
  ".mp3",
  ".m4a",
  ".aac",
  ".webm",
  ".ogg",
  ".opus",
] as const;

export const ALLOWED_AUDIO_MIME_TYPES = [
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/vnd.wave",
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/aac",
  "audio/x-aac",
  "audio/webm",
  "audio/ogg",
  "audio/opus",
] as const;

export const CreateUploadSessionRequestSchema = z.object({
  subjectId: z.string().uuid(),
  title: z.string().trim().min(2, "Lecture title is required.").max(180),
  description: z.string().trim().max(2000).default(""),
  languageHint: AudioLanguageHintSchema.default("AUTO"),
  lectureDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Lecture date must be YYYY-MM-DD.")
    .nullable()
    .optional(),
  filename: z.string().trim().min(1, "Audio filename is required.").max(255),
  mimeType: z.string().trim().min(1, "MIME type is required.").max(120),
  sizeBytes: z.coerce.number().int().positive("Audio file cannot be empty."),
});
export type CreateUploadSessionRequest = z.infer<typeof CreateUploadSessionRequestSchema>;

export const UploadSessionResponseDtoSchema = z.object({
  uploadId: z.string().uuid(),
  uploadPath: z.string(),
  completePath: z.string(),
  maxBytes: z.number().int().positive(),
  expiresAt: z.string().datetime(),
});
export type UploadSessionResponseDto = z.infer<typeof UploadSessionResponseDtoSchema>;

export const UploadContentUploadedDtoSchema = z.object({
  uploadId: z.string().uuid(),
  status: z.enum(["UPLOADED"]),
  sizeBytes: z.number().int().positive(),
  sha256: z.string(),
});
export type UploadContentUploadedDto = z.infer<typeof UploadContentUploadedDtoSchema>;

export const LectureAssetDtoSchema = z.object({
  id: z.string().uuid(),
  kind: LectureAssetKindSchema,
  mimeType: z.string(),
  originalFilename: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative().nullable(),
  createdAt: z.string().datetime(),
});
export type LectureAssetDto = z.infer<typeof LectureAssetDtoSchema>;

export const LectureSummaryDtoSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string(),
  languageHint: AudioLanguageHintSchema,
  lectureDate: z.string().nullable(),
  courseId: z.string().uuid(),
  courseCode: z.string(),
  courseTitle: z.string(),
  semesterId: z.string().uuid(),
  semesterCode: z.string(),
  semesterName: z.string(),
  subjectId: z.string().uuid(),
  subjectCode: z.string(),
  subjectTitle: z.string(),
  ownerTeacherId: z.string().uuid(),
  ownerTeacherName: z.string(),
  processingStatus: LectureProcessingStatusSchema,
  publicationStatus: LecturePublicationStatusSchema,
  publishedAt: z.string().datetime().nullable().optional(),
  durationMs: z.number().int().nonnegative().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type LectureSummaryDto = z.infer<typeof LectureSummaryDtoSchema>;

export const LectureDetailDtoSchema = LectureSummaryDtoSchema.extend({
  assets: z.array(LectureAssetDtoSchema),
  permissions: z.object({
    canEditContent: z.boolean(),
    canPublish: z.boolean(),
    canTrash: z.boolean(),
    canStreamAudio: z.boolean(),
  }),
});
export type LectureDetailDto = z.infer<typeof LectureDetailDtoSchema>;

export const LecturesListQuerySchema = z.object({
  subjectId: z.string().uuid().optional(),
  semesterId: z.string().uuid().optional(),
  courseId: z.string().uuid().optional(),
  processingStatus: LectureProcessingStatusSchema.optional(),
  publicationStatus: LecturePublicationStatusSchema.optional(),
  search: z.string().trim().max(120).optional(),
  q: z.string().trim().max(120).optional(),
  dateFrom: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "dateFrom must be YYYY-MM-DD.")
    .optional(),
  dateTo: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "dateTo must be YYYY-MM-DD.")
    .optional(),
});
export type LecturesListQuery = z.infer<typeof LecturesListQuerySchema>;

export const TranscriptExportFormatSchema = z.enum(["txt", "pdf", "docx"]);
export type TranscriptExportFormat = z.infer<typeof TranscriptExportFormatSchema>;

export const NotesExportFormatSchema = z.enum(["txt", "md", "pdf", "docx"]);
export type NotesExportFormat = z.infer<typeof NotesExportFormatSchema>;

export const LecturePreviewDtoSchema = z.object({
  lecture: LectureDetailDtoSchema,
  transcript: TranscriptDetailDtoSchema.nullable(),
  notes: NotesDetailDtoSchema.nullable(),
  notice: z.string(),
});
export type LecturePreviewDto = z.infer<typeof LecturePreviewDtoSchema>;
