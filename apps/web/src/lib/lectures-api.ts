import type {
  LectureDetailDto,
  LecturePreviewDto,
  NotesExportFormat,
  TranscriptExportFormat,
} from "@slate/contracts";
import { apiRequest } from "./api-client";

export function publishLecture(lectureId: string): Promise<LectureDetailDto> {
  return apiRequest<LectureDetailDto>(`/api/v1/lectures/${lectureId}/publish`, {
    method: "POST",
    body: {},
  });
}

export function unpublishLecture(lectureId: string): Promise<LectureDetailDto> {
  return apiRequest<LectureDetailDto>(`/api/v1/lectures/${lectureId}/unpublish`, {
    method: "POST",
    body: {},
  });
}

export function previewLecture(
  lectureId: string,
  signal?: AbortSignal,
): Promise<LecturePreviewDto> {
  return apiRequest<LecturePreviewDto>(`/api/v1/lectures/${lectureId}/preview`, { signal });
}

export function getTranscriptExportUrl(lectureId: string, format: TranscriptExportFormat): string {
  return `/api/v1/lectures/${lectureId}/exports/transcript?format=${encodeURIComponent(format)}`;
}

export function getNotesExportUrl(lectureId: string, format: NotesExportFormat): string {
  return `/api/v1/lectures/${lectureId}/exports/notes?format=${encodeURIComponent(format)}`;
}

export function getLectureAudioUrl(lectureId: string): string {
  return `/api/v1/lectures/${lectureId}/audio`;
}
