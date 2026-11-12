import type {
  CreateTranscriptVersionRequest,
  LectureProcessingStatus,
  LecturePublicationStatus,
  TranscriptDetailDto,
  TranscriptVersionSummaryDto,
  UpdateTranscriptSegmentRequest,
  UpdateTranscriptSpeakerRequest,
} from "@slate/contracts";
import {
  CreateTranscriptVersionRequestSchema,
  UpdateTranscriptSegmentRequestSchema,
  UpdateTranscriptSpeakerRequestSchema,
} from "@slate/contracts";
import { canEditLectureContent, canViewLecture, type LecturePolicyTarget } from "@slate/domain";
import { AppError } from "../lib/errors.js";
import type { AuthenticatedUser } from "../types/express.d.ts";
import type { AuditService } from "./audit-service.js";
import type { RequestClientMeta } from "./auth-service.js";

export interface LectureTranscriptScopeRecord {
  id: string;
  ownerTeacherId: string;
  subjectId: string;
  courseId: string;
  semesterId: string;
  processingStatus: LectureProcessingStatus;
  publicationStatus: LecturePublicationStatus;
  deletedAt: Date | null;
  purgeAfter: Date | null;
  activeTranscriptVersionId: string | null;
  isTeacherAssigned: boolean;
  isStudentEnrolled: boolean;
}

export interface CreateTranscriptVersionStoreInput {
  lectureId: string;
  actorUserId: string;
  request: CreateTranscriptVersionRequest;
}

export interface UpdateTranscriptSegmentStoreInput {
  lectureId: string;
  actorUserId: string;
  segmentId: string;
  request: UpdateTranscriptSegmentRequest;
}

export interface UpdateTranscriptSpeakerStoreInput {
  lectureId: string;
  actorUserId: string;
  speakerId: string;
  request: UpdateTranscriptSpeakerRequest;
}

export interface TranscriptStore {
  findLectureScopeForActor(
    lectureId: string,
    actorUserId: string,
  ): Promise<LectureTranscriptScopeRecord | null>;
  findTranscriptDetail(lectureId: string, versionId?: string): Promise<TranscriptDetailDto | null>;
  listTranscriptVersions(lectureId: string): Promise<TranscriptVersionSummaryDto[]>;
  createVersionFromBase(input: CreateTranscriptVersionStoreInput): Promise<{
    detail: TranscriptDetailDto;
    editedSegmentCount: number;
  }>;
  updateSegmentAsNewVersion(
    input: UpdateTranscriptSegmentStoreInput,
  ): Promise<{ detail: TranscriptDetailDto; fromVersionNumber: number }>;
  updateSpeakerAsNewVersion(
    input: UpdateTranscriptSpeakerStoreInput,
  ): Promise<{ detail: TranscriptDetailDto; fromVersionNumber: number }>;
}

function toPolicyTarget(scope: LectureTranscriptScopeRecord): LecturePolicyTarget {
  return {
    id: scope.id,
    ownerTeacherId: scope.ownerTeacherId,
    subjectId: scope.subjectId,
    courseId: scope.courseId,
    semesterId: scope.semesterId,
    processingStatus: scope.processingStatus,
    publicationStatus: scope.publicationStatus,
    deletedAt: scope.deletedAt,
    purgeAfter: scope.purgeAfter,
  };
}

export class TranscriptService {
  constructor(
    private readonly store: TranscriptStore,
    private readonly auditService: AuditService,
  ) {}

  private async loadAuthorizedViewScope(
    actor: AuthenticatedUser,
    lectureId: string,
  ): Promise<LectureTranscriptScopeRecord> {
    const scope = await this.store.findLectureScopeForActor(lectureId, actor.id);
    if (!scope || scope.deletedAt !== null || scope.publicationStatus === "TRASHED") {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Lecture not found.",
      });
    }

    const allowed = canViewLecture(actor, toPolicyTarget(scope), {
      isAssignedToLectureScope: scope.isTeacherAssigned,
      isEnrolledInLectureScope: scope.isStudentEnrolled,
    });
    if (!allowed) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "You do not have permission to view this lecture transcript.",
      });
    }

    return scope;
  }

  private async loadAuthorizedEditScope(
    actor: AuthenticatedUser,
    lectureId: string,
  ): Promise<LectureTranscriptScopeRecord> {
    const scope = await this.store.findLectureScopeForActor(lectureId, actor.id);
    if (!scope || scope.deletedAt !== null || scope.publicationStatus === "TRASHED") {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Lecture not found.",
      });
    }

    const allowed = canEditLectureContent(actor, toPolicyTarget(scope), {
      isAssignedToLectureScope: scope.isTeacherAssigned,
      isEnrolledInLectureScope: scope.isStudentEnrolled,
    });
    if (!allowed) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "You do not have permission to edit this lecture transcript.",
      });
    }

    return scope;
  }

  async getTranscript(
    actor: AuthenticatedUser,
    lectureId: string,
    requestedVersionId?: string,
  ): Promise<TranscriptDetailDto> {
    const scope = await this.loadAuthorizedViewScope(actor, lectureId);

    if (
      actor.role === "STUDENT" &&
      requestedVersionId !== undefined &&
      requestedVersionId !== scope.activeTranscriptVersionId
    ) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Students can only access the current published transcript.",
      });
    }

    const detail = await this.store.findTranscriptDetail(
      lectureId,
      actor.role === "STUDENT" ? undefined : requestedVersionId,
    );
    if (!detail) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Transcript is not available yet for this lecture.",
      });
    }

    return detail;
  }

  async listVersions(
    actor: AuthenticatedUser,
    lectureId: string,
  ): Promise<TranscriptVersionSummaryDto[]> {
    await this.loadAuthorizedEditScope(actor, lectureId);
    return this.store.listTranscriptVersions(lectureId);
  }

  async createVersion(
    actor: AuthenticatedUser,
    lectureId: string,
    rawInput: unknown,
    meta: RequestClientMeta,
  ): Promise<TranscriptDetailDto> {
    await this.loadAuthorizedEditScope(actor, lectureId);
    const request = CreateTranscriptVersionRequestSchema.parse(rawInput);

    if (request.segments) {
      for (let i = 0; i < request.segments.length; i++) {
        const seg = request.segments[i]!;
        if (seg.endMs < seg.startMs) {
          throw new AppError({
            statusCode: 400,
            code: "VALIDATION_ERROR",
            message: "Segment end timestamp cannot be earlier than start timestamp.",
            fields: { [`segments.${i}.endMs`]: "endMs must be greater than or equal to startMs." },
          });
        }
      }
    }

    const { detail, editedSegmentCount } = await this.store.createVersionFromBase({
      lectureId,
      actorUserId: actor.id,
      request,
    });

    await this.auditService.record({
      actorUserId: actor.id,
      action: "TRANSCRIPT_VERSION_CREATED",
      resourceType: "TranscriptVersion",
      resourceId: detail.version.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        lectureId,
        baseVersionId: request.baseVersionId,
        versionNumber: detail.version.versionNumber,
        makeCurrent: request.makeCurrent,
        editedSegmentCount,
      },
    });

    return detail;
  }

  async updateSegment(
    actor: AuthenticatedUser,
    lectureId: string,
    segmentId: string,
    rawInput: unknown,
    meta: RequestClientMeta,
  ): Promise<TranscriptDetailDto> {
    await this.loadAuthorizedEditScope(actor, lectureId);
    const request = UpdateTranscriptSegmentRequestSchema.parse(rawInput);

    const { detail, fromVersionNumber } = await this.store.updateSegmentAsNewVersion({
      lectureId,
      actorUserId: actor.id,
      segmentId,
      request,
    });

    await this.auditService.record({
      actorUserId: actor.id,
      action: "TRANSCRIPT_SEGMENT_UPDATED",
      resourceType: "TranscriptVersion",
      resourceId: detail.version.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        lectureId,
        segmentId,
        fromVersionNumber,
        toVersionNumber: detail.version.versionNumber,
      },
    });

    return detail;
  }

  async updateSpeaker(
    actor: AuthenticatedUser,
    lectureId: string,
    speakerId: string,
    rawInput: unknown,
    meta: RequestClientMeta,
  ): Promise<TranscriptDetailDto> {
    await this.loadAuthorizedEditScope(actor, lectureId);
    const request = UpdateTranscriptSpeakerRequestSchema.parse(rawInput);

    const { detail, fromVersionNumber } = await this.store.updateSpeakerAsNewVersion({
      lectureId,
      actorUserId: actor.id,
      speakerId,
      request,
    });

    await this.auditService.record({
      actorUserId: actor.id,
      action: "TRANSCRIPT_SPEAKER_UPDATED",
      resourceType: "TranscriptVersion",
      resourceId: detail.version.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        lectureId,
        speakerId,
        fromVersionNumber,
        toVersionNumber: detail.version.versionNumber,
      },
    });

    return detail;
  }
}
