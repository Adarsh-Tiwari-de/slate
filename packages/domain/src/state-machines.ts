import type { LectureProcessingStatus, LecturePublicationStatus } from "@slate/contracts";

const VALID_PROCESSING_TRANSITIONS: Readonly<
  Record<LectureProcessingStatus, readonly LectureProcessingStatus[]>
> = {
  UPLOADED: ["QUEUED", "FAILED", "CANCELLED"],
  QUEUED: ["PREPROCESSING", "FAILED", "CANCELLED"],
  PREPROCESSING: ["TRANSCRIBING", "FAILED", "CANCELLED"],
  TRANSCRIBING: ["DIARIZING", "GENERATING_NOTES", "REVIEW_REQUIRED", "FAILED", "CANCELLED"],
  DIARIZING: ["GENERATING_NOTES", "REVIEW_REQUIRED", "FAILED", "CANCELLED"],
  GENERATING_NOTES: ["REVIEW_REQUIRED", "COMPLETED", "FAILED", "CANCELLED"],
  REVIEW_REQUIRED: ["GENERATING_NOTES", "COMPLETED", "QUEUED"],
  FAILED: ["QUEUED", "CANCELLED"],
  CANCELLED: ["QUEUED"],
  COMPLETED: ["GENERATING_NOTES", "QUEUED"],
};

export function canTransitionProcessingStatus(
  from: LectureProcessingStatus,
  to: LectureProcessingStatus,
): boolean {
  return VALID_PROCESSING_TRANSITIONS[from].includes(to);
}

export function computePurgeAfterDate(deletedAt: Date, retentionDays = 30): Date {
  const result = new Date(deletedAt.getTime());
  result.setUTCDate(result.getUTCDate() + retentionDays);
  return result;
}

export function resolveRestoredPublicationStatus(
  preTrashStatus: LecturePublicationStatus | null | undefined,
): Exclude<LecturePublicationStatus, "TRASHED"> {
  if (preTrashStatus === "PUBLISHED") {
    return "PUBLISHED";
  }
  if (preTrashStatus === "UNPUBLISHED") {
    return "UNPUBLISHED";
  }
  return "DRAFT";
}
