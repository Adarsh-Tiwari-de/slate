import crypto from "node:crypto";
import path from "node:path";
import type { Readable } from "node:stream";
import type {
  AudioLanguageHint,
  CreateUploadSessionRequest,
  LectureAssetDto,
  LectureDetailDto,
  LectureProcessingJobPayload,
  LectureProcessingStatus,
  LecturePublicationStatus,
  LecturesListQuery,
  LectureSummaryDto,
  UploadContentUploadedDto,
  UploadSessionResponseDto,
} from "@slate/contracts";
import {
  canEditLectureContent,
  canPreviewLecture,
  canPublishLecture,
  canTrashLecture,
  canUnpublishLecture,
  canUploadLecture,
  canViewLecture,
  type LecturePolicyTarget,
} from "@slate/domain";
import { StorageError, type StorageAdapter } from "@slate/storage";
import {
  assertAllowedAudioMime,
  extractSafeAudioExtension,
  type AudioInspector,
} from "../lib/audio-inspection.js";
import { AppError } from "../lib/errors.js";
import type { AuthenticatedUser } from "../types/express.d.ts";
import type { AuditService } from "./audit-service.js";
import type { RequestClientMeta } from "./auth-service.js";
import type { ProcessingService } from "./processing-service.js";

export interface SubjectScopeLookup {
  subjectId: string;
  semesterId: string;
  courseId: string;
  subjectArchived: boolean;
  semesterActive: boolean;
  courseArchived: boolean;
  isTeacherAssigned: boolean;
  isStudentEnrolled: boolean;
}

export interface StoredUploadSessionRecord {
  id: string;
  teacherId: string;
  courseId: string;
  semesterId: string;
  subjectId: string;
  title: string;
  description: string;
  languageHint: AudioLanguageHint;
  lectureDate: Date | null;
  declaredFilename: string;
  declaredMimeType: string;
  declaredSizeBytes: number;
  storageKey: string;
  uploadedSizeBytes: number | null;
  uploadedSha256: string | null;
  status: "PENDING" | "UPLOADED" | "COMPLETED" | "EXPIRED" | "CANCELLED";
  expiresAt: Date;
}

export interface StoredAudioStreamAsset {
  storageKey: string;
  mimeType: string;
  originalFilename: string;
  sizeBytes: number;
}

export interface StoredLectureAccessRecord {
  summary: LectureSummaryDto;
  assets: LectureAssetDto[];
  deletedAt: Date | null;
  purgeAfter: Date | null;
  activeTranscriptVersionId: string | null;
  activeNotesVersionId: string | null;
  audioAsset: StoredAudioStreamAsset | null;
  isTeacherAssigned: boolean;
  isStudentEnrolled: boolean;
}

export interface LecturesStore {
  getSubjectScope(subjectId: string, actorUserId: string): Promise<SubjectScopeLookup | null>;
  createUploadSession(input: {
    id: string;
    teacherId: string;
    courseId: string;
    semesterId: string;
    subjectId: string;
    title: string;
    description: string;
    languageHint: AudioLanguageHint;
    lectureDate: Date | null;
    declaredFilename: string;
    declaredMimeType: string;
    declaredSizeBytes: number;
    storageKey: string;
    expiresAt: Date;
  }): Promise<StoredUploadSessionRecord>;
  findUploadSessionById(uploadId: string): Promise<StoredUploadSessionRecord | null>;
  markUploadSessionUploaded(input: {
    uploadId: string;
    sizeBytes: number;
    sha256: string;
    mimeType: string;
  }): Promise<StoredUploadSessionRecord>;
  cancelUploadSession(uploadId: string): Promise<void>;
  finalizeUploadIntoLecture(input: {
    uploadId: string;
    lectureId: string;
    assetId: string;
    runId: string;
    outboxEventId: string;
    mimeType: string;
    sizeBytes: number;
    sha256: string;
    durationMs: number;
  }): Promise<{ summary: LectureSummaryDto; initialJob: LectureProcessingJobPayload }>;
  listLecturesForActor(
    actor: AuthenticatedUser,
    query: LecturesListQuery,
  ): Promise<LectureSummaryDto[]>;
  findLectureForActor(
    lectureId: string,
    actorUserId: string,
  ): Promise<StoredLectureAccessRecord | null>;
  publishLecture(input: {
    lectureId: string;
    publishedById: string;
    publishedAt: Date;
  }): Promise<LectureSummaryDto>;
  unpublishLecture(input: { lectureId: string }): Promise<LectureSummaryDto>;
}

export interface LecturesServiceConfig {
  maxAudioUploadBytes: number;
  maxAudioDurationSeconds: number;
  studentAudioPlaybackEnabled: boolean;
  uploadSessionTtlMs?: number;
}

function toPolicyTarget(
  summary: LectureSummaryDto,
  deletedAt: Date | null,
  purgeAfter: Date | null,
): LecturePolicyTarget {
  return {
    id: summary.id,
    ownerTeacherId: summary.ownerTeacherId,
    subjectId: summary.subjectId,
    courseId: summary.courseId,
    semesterId: summary.semesterId,
    processingStatus: summary.processingStatus as LectureProcessingStatus,
    publicationStatus: summary.publicationStatus as LecturePublicationStatus,
    deletedAt,
    purgeAfter,
  };
}

export class LecturesService {
  private readonly uploadTtlMs: number;

  constructor(
    private readonly store: LecturesStore,
    private readonly storage: StorageAdapter,
    private readonly audioInspector: AudioInspector,
    private readonly auditService: AuditService,
    private readonly config: LecturesServiceConfig,
    private readonly processingService?: ProcessingService,
  ) {
    this.uploadTtlMs = config.uploadSessionTtlMs ?? 30 * 60 * 1000;
  }

  async createUploadSession(
    actor: AuthenticatedUser,
    input: CreateUploadSessionRequest,
  ): Promise<UploadSessionResponseDto> {
    const scope = await this.store.getSubjectScope(input.subjectId, actor.id);
    if (!scope) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Subject not found.",
      });
    }

    if (scope.subjectArchived || !scope.semesterActive || scope.courseArchived) {
      throw new AppError({
        statusCode: 422,
        code: "UNPROCESSABLE_ENTITY",
        message: "Cannot upload lectures to an archived or inactive subject/semester.",
      });
    }

    const permitted = canUploadLecture(actor, {
      isAssignedToLectureScope: scope.isTeacherAssigned,
      canAdminUploadForSupport: true,
    });
    if (!permitted) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "You are not assigned to upload lectures for this subject.",
      });
    }

    const safeExt = extractSafeAudioExtension(input.filename);
    const normalizedMime = assertAllowedAudioMime(input.mimeType);

    if (input.sizeBytes > this.config.maxAudioUploadBytes) {
      throw new AppError({
        statusCode: 413,
        code: "FILE_TOO_LARGE",
        message: `Audio file exceeds maximum upload limit of ${this.config.maxAudioUploadBytes} bytes.`,
      });
    }

    const uploadId = crypto.randomUUID();
    const storageKey = `lectures/${uploadId}/${crypto.randomUUID()}${safeExt}`;
    const expiresAt = new Date(Date.now() + this.uploadTtlMs);

    await this.store.createUploadSession({
      id: uploadId,
      teacherId: actor.id,
      courseId: scope.courseId,
      semesterId: scope.semesterId,
      subjectId: scope.subjectId,
      title: input.title,
      description: input.description,
      languageHint: input.languageHint,
      lectureDate: input.lectureDate ? new Date(`${input.lectureDate}T00:00:00.000Z`) : null,
      declaredFilename: path.basename(input.filename.trim()),
      declaredMimeType: normalizedMime,
      declaredSizeBytes: input.sizeBytes,
      storageKey,
      expiresAt,
    });

    return {
      uploadId,
      uploadPath: `/api/v1/lectures/uploads/${uploadId}/content`,
      completePath: `/api/v1/lectures/uploads/${uploadId}/complete`,
      maxBytes: this.config.maxAudioUploadBytes,
      expiresAt: expiresAt.toISOString(),
    };
  }

  private async loadOwnedSession(
    actor: AuthenticatedUser,
    uploadId: string,
  ): Promise<StoredUploadSessionRecord> {
    const session = await this.store.findUploadSessionById(uploadId);
    if (!session) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Upload session not found.",
      });
    }
    if (actor.role !== "ADMIN" && session.teacherId !== actor.id) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "You do not own this upload session.",
      });
    }
    if (session.expiresAt.getTime() <= Date.now()) {
      throw new AppError({
        statusCode: 422,
        code: "UNPROCESSABLE_ENTITY",
        message: "Upload session has expired. Start a new upload.",
      });
    }
    return session;
  }

  async uploadContentStream(
    actor: AuthenticatedUser,
    uploadId: string,
    stream: Readable,
    rawContentType: string | undefined,
  ): Promise<UploadContentUploadedDto> {
    const session = await this.loadOwnedSession(actor, uploadId);
    if (session.status !== "PENDING") {
      throw new AppError({
        statusCode: 422,
        code: "UNPROCESSABLE_ENTITY",
        message: "Upload session is no longer accepting file content.",
      });
    }

    const contentType = assertAllowedAudioMime(rawContentType ?? session.declaredMimeType);

    let meta: { key: string; sizeBytes: number; sha256: string };
    try {
      meta = await this.storage.putStream(
        session.storageKey,
        stream,
        this.config.maxAudioUploadBytes,
      );
    } catch (error) {
      if (error instanceof StorageError && error.code === "PAYLOAD_TOO_LARGE") {
        throw new AppError({
          statusCode: 413,
          code: "FILE_TOO_LARGE",
          message: `Audio file exceeds maximum upload limit of ${this.config.maxAudioUploadBytes} bytes.`,
        });
      }
      throw error;
    }

    if (meta.sizeBytes === 0) {
      await this.storage.deleteObject(session.storageKey).catch(() => {});
      throw new AppError({
        statusCode: 422,
        code: "UNPROCESSABLE_ENTITY",
        message: "Uploaded audio stream was empty.",
      });
    }

    await this.store.markUploadSessionUploaded({
      uploadId: session.id,
      sizeBytes: meta.sizeBytes,
      sha256: meta.sha256,
      mimeType: contentType,
    });

    return {
      uploadId: session.id,
      status: "UPLOADED",
      sizeBytes: meta.sizeBytes,
      sha256: meta.sha256,
    };
  }

  async completeUploadSession(
    actor: AuthenticatedUser,
    uploadId: string,
    meta: RequestClientMeta,
  ): Promise<LectureSummaryDto> {
    const session = await this.loadOwnedSession(actor, uploadId);
    if (session.status !== "UPLOADED" || !session.uploadedSizeBytes || !session.uploadedSha256) {
      throw new AppError({
        statusCode: 422,
        code: "UNPROCESSABLE_ENTITY",
        message: "Audio file must be uploaded before completing the lecture.",
      });
    }

    const materialized = await this.storage.materializeLocalPath(session.storageKey);
    let inspection;
    try {
      inspection = await this.audioInspector.inspectFile({
        filePath: materialized.localPath,
        declaredMime: session.declaredMimeType,
        maxDurationSeconds: this.config.maxAudioDurationSeconds,
      });
    } catch (error) {
      await materialized.cleanup().catch(() => {});
      await this.storage.deleteObject(session.storageKey).catch(() => {});
      await this.store.cancelUploadSession(session.id).catch(() => {});
      throw error;
    }
    await materialized.cleanup().catch(() => {});

    const lectureId = crypto.randomUUID();
    const assetId = crypto.randomUUID();
    const runId = crypto.randomUUID();
    const outboxEventId = crypto.randomUUID();
    const { summary, initialJob } = await this.store.finalizeUploadIntoLecture({
      uploadId: session.id,
      lectureId,
      assetId,
      runId,
      outboxEventId,
      mimeType: session.declaredMimeType,
      sizeBytes: session.uploadedSizeBytes,
      sha256: session.uploadedSha256,
      durationMs: inspection.durationMs,
    });

    await this.auditService.record({
      actorUserId: actor.id,
      action: "LECTURE_CREATED",
      resourceType: "lecture",
      resourceId: summary.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        subjectId: summary.subjectId,
        languageHint: summary.languageHint,
        durationMs: inspection.durationMs,
        codec: inspection.codecName,
        initialRunId: runId,
      },
    });

    if (this.processingService) {
      await this.processingService.dispatchEnqueuedRun(initialJob, {
        processingStatus: summary.processingStatus,
        stageMessage: "Queued for audio processing",
        timestamp: summary.updatedAt,
      });
    }

    return summary;
  }

  async listLectures(
    actor: AuthenticatedUser,
    query: LecturesListQuery,
  ): Promise<LectureSummaryDto[]> {
    return this.store.listLecturesForActor(actor, query);
  }

  private async loadAccessibleRecord(
    lectureId: string,
    actorUserId: string,
  ): Promise<StoredLectureAccessRecord> {
    const record = await this.store.findLectureForActor(lectureId, actorUserId);
    if (!record || record.deletedAt !== null || record.summary.publicationStatus === "TRASHED") {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Lecture not found.",
      });
    }
    return record;
  }

  private toLectureDetailDto(
    actor: AuthenticatedUser,
    record: StoredLectureAccessRecord,
  ): LectureDetailDto {
    const target = toPolicyTarget(record.summary, record.deletedAt, record.purgeAfter);
    const scopeCtx = {
      isAssignedToLectureScope: record.isTeacherAssigned,
      isEnrolledInLectureScope: record.isStudentEnrolled,
    };

    const canEditContent = canEditLectureContent(actor, target, scopeCtx);
    const canPublish =
      canPublishLecture(actor, target, scopeCtx) && Boolean(record.activeTranscriptVersionId);
    const canTrash = canTrashLecture(actor, target);
    const canStreamAudio =
      actor.role === "ADMIN" || actor.role === "TEACHER" || this.config.studentAudioPlaybackEnabled;

    return {
      ...record.summary,
      assets: record.assets,
      permissions: {
        canEditContent,
        canPublish,
        canTrash,
        canStreamAudio,
      },
    };
  }

  async getLectureDetail(actor: AuthenticatedUser, lectureId: string): Promise<LectureDetailDto> {
    const record = await this.loadAccessibleRecord(lectureId, actor.id);
    const target = toPolicyTarget(record.summary, record.deletedAt, record.purgeAfter);
    const scopeCtx = {
      isAssignedToLectureScope: record.isTeacherAssigned,
      isEnrolledInLectureScope: record.isStudentEnrolled,
    };

    if (!canViewLecture(actor, target, scopeCtx)) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "You do not have permission to view this lecture.",
      });
    }

    return this.toLectureDetailDto(actor, record);
  }

  async getPreviewLectureDetail(
    actor: AuthenticatedUser,
    lectureId: string,
  ): Promise<LectureDetailDto> {
    const record = await this.loadAccessibleRecord(lectureId, actor.id);
    const target = toPolicyTarget(record.summary, record.deletedAt, record.purgeAfter);
    const scopeCtx = {
      isAssignedToLectureScope: record.isTeacherAssigned,
      isEnrolledInLectureScope: record.isStudentEnrolled,
    };

    if (!canPreviewLecture(actor, target, scopeCtx)) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Only authorized teachers or admins can preview unpublished lectures.",
      });
    }

    const baseDetail = this.toLectureDetailDto(actor, record);
    return {
      ...baseDetail,
      permissions: {
        ...baseDetail.permissions,
        canEditContent: false,
      },
    };
  }

  async publishLecture(
    actor: AuthenticatedUser,
    lectureId: string,
    meta: RequestClientMeta,
  ): Promise<LectureDetailDto> {
    const record = await this.loadAccessibleRecord(lectureId, actor.id);
    const target = toPolicyTarget(record.summary, record.deletedAt, record.purgeAfter);
    const scopeCtx = {
      isAssignedToLectureScope: record.isTeacherAssigned,
      isEnrolledInLectureScope: record.isStudentEnrolled,
    };

    if (!canEditLectureContent(actor, target, scopeCtx)) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "You do not have permission to publish this lecture.",
      });
    }

    if (!canPublishLecture(actor, target, scopeCtx) || !record.activeTranscriptVersionId) {
      throw new AppError({
        statusCode: 409,
        code: "CONFLICT",
        message:
          "Lecture cannot be published until processing completes and an active transcript exists.",
      });
    }

    const updatedSummary = await this.store.publishLecture({
      lectureId,
      publishedById: actor.id,
      publishedAt: new Date(),
    });

    await this.auditService.record({
      actorUserId: actor.id,
      action: "LECTURE_PUBLISHED",
      resourceType: "lecture",
      resourceId: lectureId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        previousPublicationStatus: record.summary.publicationStatus,
        activeTranscriptVersionId: record.activeTranscriptVersionId,
        activeNotesVersionId: record.activeNotesVersionId,
      },
    });

    return this.toLectureDetailDto(actor, {
      ...record,
      summary: updatedSummary,
    });
  }

  async unpublishLecture(
    actor: AuthenticatedUser,
    lectureId: string,
    meta: RequestClientMeta,
  ): Promise<LectureDetailDto> {
    const record = await this.loadAccessibleRecord(lectureId, actor.id);
    const target = toPolicyTarget(record.summary, record.deletedAt, record.purgeAfter);
    const scopeCtx = {
      isAssignedToLectureScope: record.isTeacherAssigned,
      isEnrolledInLectureScope: record.isStudentEnrolled,
    };

    if (!canUnpublishLecture(actor, target, scopeCtx)) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "You do not have permission to unpublish this lecture.",
      });
    }

    if (record.summary.publicationStatus !== "PUBLISHED") {
      throw new AppError({
        statusCode: 409,
        code: "CONFLICT",
        message: "Only currently published lectures can be unpublished.",
      });
    }

    const updatedSummary = await this.store.unpublishLecture({ lectureId });

    await this.auditService.record({
      actorUserId: actor.id,
      action: "LECTURE_UNPUBLISHED",
      resourceType: "lecture",
      resourceId: lectureId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        previousPublicationStatus: record.summary.publicationStatus,
      },
    });

    return this.toLectureDetailDto(actor, {
      ...record,
      summary: updatedSummary,
    });
  }

  async resolveAudioStreamTarget(
    actor: AuthenticatedUser,
    lectureId: string,
  ): Promise<StoredAudioStreamAsset> {
    const record = await this.loadAccessibleRecord(lectureId, actor.id);
    const target = toPolicyTarget(record.summary, record.deletedAt, record.purgeAfter);
    const scopeCtx = {
      isAssignedToLectureScope: record.isTeacherAssigned,
      isEnrolledInLectureScope: record.isStudentEnrolled,
    };

    if (!canViewLecture(actor, target, scopeCtx)) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "You do not have permission to stream audio for this lecture.",
      });
    }

    if (actor.role === "STUDENT" && !this.config.studentAudioPlaybackEnabled) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Audio playback for students is disabled by institution configuration.",
      });
    }

    if (!record.audioAsset) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "No playable audio asset exists for this lecture.",
      });
    }

    const head = await this.storage.headObject(record.audioAsset.storageKey);
    if (!head) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Audio asset is unavailable in storage.",
      });
    }

    return {
      ...record.audioAsset,
      sizeBytes: head.sizeBytes,
    };
  }

  openAudioReadStream(storageKey: string, range?: { start?: number; end?: number }): Readable {
    return this.storage.createReadStream(storageKey, range);
  }
}
