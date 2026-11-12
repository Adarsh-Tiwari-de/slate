import type {
  CreateNotesVersionRequest,
  GenerateNotesRequest,
  LectureProcessingStateDto,
  NotesDetailDto,
  NotesVersionListResponse,
  UpdateNotesRequest,
} from "@slate/contracts";
import { apiRequest } from "./api-client";

export function getLectureNotes(
  lectureId: string,
  versionId?: string,
  signal?: AbortSignal,
): Promise<NotesDetailDto> {
  const query = versionId ? `?versionId=${encodeURIComponent(versionId)}` : "";
  return apiRequest<NotesDetailDto>(`/api/v1/lectures/${lectureId}/notes${query}`, { signal });
}

export function listNotesVersions(
  lectureId: string,
  signal?: AbortSignal,
): Promise<NotesVersionListResponse> {
  return apiRequest<NotesVersionListResponse>(`/api/v1/lectures/${lectureId}/notes/versions`, {
    signal,
  });
}

export function generateLectureNotes(
  lectureId: string,
  payload: Partial<GenerateNotesRequest>,
): Promise<LectureProcessingStateDto> {
  return apiRequest<LectureProcessingStateDto>(`/api/v1/lectures/${lectureId}/notes/generate`, {
    method: "POST",
    body: payload,
  });
}

export function createNotesVersion(
  lectureId: string,
  payload: CreateNotesVersionRequest,
): Promise<NotesDetailDto> {
  return apiRequest<NotesDetailDto>(`/api/v1/lectures/${lectureId}/notes/versions`, {
    method: "POST",
    body: payload,
  });
}

export function updateLectureNotes(
  lectureId: string,
  payload: UpdateNotesRequest,
): Promise<NotesDetailDto> {
  return apiRequest<NotesDetailDto>(`/api/v1/lectures/${lectureId}/notes`, {
    method: "PATCH",
    body: payload,
  });
}
