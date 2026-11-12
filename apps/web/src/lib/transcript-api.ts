import type {
  CreateTranscriptVersionRequest,
  TranscriptDetailDto,
  TranscriptVersionListResponse,
  UpdateTranscriptSegmentRequest,
  UpdateTranscriptSpeakerRequest,
} from "@slate/contracts";
import { apiRequest } from "./api-client";

export function getLectureTranscript(
  lectureId: string,
  versionId?: string,
  signal?: AbortSignal,
): Promise<TranscriptDetailDto> {
  const query = versionId ? `?versionId=${encodeURIComponent(versionId)}` : "";
  return apiRequest<TranscriptDetailDto>(`/api/v1/lectures/${lectureId}/transcript${query}`, {
    signal,
  });
}

export function listTranscriptVersions(
  lectureId: string,
  signal?: AbortSignal,
): Promise<TranscriptVersionListResponse> {
  return apiRequest<TranscriptVersionListResponse>(
    `/api/v1/lectures/${lectureId}/transcript/versions`,
    { signal },
  );
}

export function createTranscriptVersion(
  lectureId: string,
  payload: CreateTranscriptVersionRequest,
): Promise<TranscriptDetailDto> {
  return apiRequest<TranscriptDetailDto>(`/api/v1/lectures/${lectureId}/transcript/versions`, {
    method: "POST",
    body: payload,
  });
}

export function updateTranscriptSegment(
  lectureId: string,
  segmentId: string,
  payload: UpdateTranscriptSegmentRequest,
): Promise<TranscriptDetailDto> {
  return apiRequest<TranscriptDetailDto>(
    `/api/v1/lectures/${lectureId}/transcript/segments/${segmentId}`,
    {
      method: "PATCH",
      body: payload,
    },
  );
}

export function updateTranscriptSpeaker(
  lectureId: string,
  speakerId: string,
  payload: UpdateTranscriptSpeakerRequest,
): Promise<TranscriptDetailDto> {
  return apiRequest<TranscriptDetailDto>(
    `/api/v1/lectures/${lectureId}/transcript/speakers/${speakerId}`,
    {
      method: "PATCH",
      body: payload,
    },
  );
}
