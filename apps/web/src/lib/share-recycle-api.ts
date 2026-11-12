import type {
  CreateShareLinkRequest,
  CreateShareLinkResponseDto,
  LectureSummaryDto,
  PublicSharedLectureDto,
  RecycleBinItemDto,
  ShareLinkDto,
} from "@slate/contracts";
import { apiRequest } from "./api-client";

export async function listShareLinks(lectureId: string): Promise<ShareLinkDto[]> {
  const res = await apiRequest<{ items: ShareLinkDto[] }>(
    `/api/v1/lectures/${lectureId}/share-links`,
  );
  return res.items;
}

export async function createShareLink(
  lectureId: string,
  payload: CreateShareLinkRequest,
): Promise<CreateShareLinkResponseDto> {
  return apiRequest<CreateShareLinkResponseDto>(`/api/v1/lectures/${lectureId}/share-links`, {
    method: "POST",
    body: payload,
  });
}

export async function revokeShareLink(lectureId: string, shareLinkId: string): Promise<void> {
  await apiRequest<void>(`/api/v1/lectures/${lectureId}/share-links/${shareLinkId}`, {
    method: "DELETE",
  });
}

export async function fetchPublicSharedLecture(token: string): Promise<PublicSharedLectureDto> {
  return apiRequest<PublicSharedLectureDto>(`/api/v1/shared/${encodeURIComponent(token)}`);
}

export async function trashLecture(lectureId: string): Promise<void> {
  await apiRequest<void>(`/api/v1/lectures/${lectureId}`, {
    method: "DELETE",
  });
}

export async function listRecycleBin(): Promise<RecycleBinItemDto[]> {
  const res = await apiRequest<{ items: RecycleBinItemDto[] }>("/api/v1/lectures/trash");
  return res.items;
}

export async function restoreLecture(lectureId: string): Promise<LectureSummaryDto> {
  return apiRequest<LectureSummaryDto>(`/api/v1/lectures/${lectureId}/restore`, {
    method: "POST",
  });
}

export async function purgeExpiredLectureAdmin(lectureId: string): Promise<void> {
  await apiRequest<void>(`/api/v1/admin/lectures/${lectureId}/purge`, {
    method: "POST",
  });
}
