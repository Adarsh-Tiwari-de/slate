import { z } from "zod";
import { LecturePublicationStatusSchema } from "./common.js";
import { AudioLanguageHintSchema, LectureSummaryDtoSchema } from "./lectures.js";
import { NotesDetailDtoSchema } from "./notes.js";
import { TranscriptDetailDtoSchema } from "./transcripts.js";

export const CreateShareLinkRequestSchema = z.object({
  label: z.string().trim().max(120).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
});
export type CreateShareLinkRequest = z.infer<typeof CreateShareLinkRequestSchema>;

export const ShareLinkDtoSchema = z.object({
  id: z.string().uuid(),
  lectureId: z.string().uuid(),
  label: z.string().nullable(),
  tokenPrefix: z.string(),
  createdByUserId: z.string().uuid(),
  createdByName: z.string(),
  createdAt: z.string().datetime(),
  revokedAt: z.string().datetime().nullable(),
  expiresAt: z.string().datetime().nullable(),
  lastAccessedAt: z.string().datetime().nullable(),
  accessCount: z.number().int().nonnegative(),
});
export type ShareLinkDto = z.infer<typeof ShareLinkDtoSchema>;

export const CreateShareLinkResponseDtoSchema = z.object({
  shareLink: ShareLinkDtoSchema,
  token: z.string(),
  shareUrl: z.string(),
});
export type CreateShareLinkResponseDto = z.infer<typeof CreateShareLinkResponseDtoSchema>;

export const PublicSharedLectureDtoSchema = z.object({
  lecture: z.object({
    id: z.string().uuid(),
    title: z.string(),
    description: z.string(),
    languageHint: AudioLanguageHintSchema,
    lectureDate: z.string().nullable(),
    courseCode: z.string(),
    courseTitle: z.string(),
    semesterCode: z.string(),
    semesterName: z.string(),
    subjectCode: z.string(),
    subjectTitle: z.string(),
    ownerTeacherName: z.string(),
    publishedAt: z.string().datetime().nullable(),
    durationMs: z.number().int().nonnegative().nullable(),
  }),
  transcript: TranscriptDetailDtoSchema.nullable(),
  notes: NotesDetailDtoSchema.nullable(),
});
export type PublicSharedLectureDto = z.infer<typeof PublicSharedLectureDtoSchema>;

export const RecycleBinItemDtoSchema = LectureSummaryDtoSchema.extend({
  deletedAt: z.string().datetime(),
  purgeAfter: z.string().datetime(),
  preTrashPublicationStatus: LecturePublicationStatusSchema.nullable(),
  canRestore: z.boolean(),
});
export type RecycleBinItemDto = z.infer<typeof RecycleBinItemDtoSchema>;
