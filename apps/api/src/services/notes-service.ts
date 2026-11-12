import type {
  CreateNotesVersionRequest,
  GenerateNotesRequest,
  LectureProcessingStateDto,
  LectureProcessingStatus,
  LecturePublicationStatus,
  NotesDetailDto,
  NotesVersionSummaryDto,
  UpdateNotesRequest,
} from "@slate/contracts";
import {
  CreateNotesVersionRequestSchema,
  GenerateNotesRequestSchema,
  renderStructuredNotesToMarkdown,
  UpdateNotesRequestSchema,
} from "@slate/contracts";
import { canEditLectureContent, canViewLecture, type LecturePolicyTarget } from "@slate/domain";
import { AppError } from "../lib/errors.js";
import type { AuthenticatedUser } from "../types/express.d.ts";
import type { AuditService } from "./audit-service.js";
import type { RequestClientMeta } from "./auth-service.js";
import type { ProcessingService } from "./processing-service.js";

export interface LectureNotesScopeRecord {
  id: string;
  ownerTeacherId: string;
  subjectId: string;
  courseId: string;
  semesterId: string;
  processingStatus: LectureProcessingStatus;
  publicationStatus: LecturePublicationStatus;
  deletedAt: Date | null;
  purgeAfter: Date | null;
  activeNotesVersionId: string | null;
  activeTranscriptVersionId: string | null;
  isTeacherAssigned: boolean;
  isStudentEnrolled: boolean;
}

export interface NotesStore {
  findLectureScopeForActor(
    lectureId: string,
    actorUserId: string,
  ): Promise<LectureNotesScopeRecord | null>;
  findNotesDetail(lectureId: string, versionId?: string): Promise<NotesDetailDto | null>;
  listNotesVersions(lectureId: string): Promise<NotesVersionSummaryDto[]>;
  findTargetTranscriptVersionId(
    lectureId: string,
    requestedVersionId?: string,
  ): Promise<{ id: string; versionNumber: number } | null>;
  createVersionFromBase(input: {
    lectureId: string;
    actorUserId: string;
    request: CreateNotesVersionRequest;
    renderedMarkdown: string;
  }): Promise<NotesDetailDto>;
  updateCurrentAsNewVersion(input: {
    lectureId: string;
    actorUserId: string;
    request: UpdateNotesRequest;
    renderedMarkdown: string;
  }): Promise<{ detail: NotesDetailDto; fromVersionNumber: number }>;
}

function toPolicyTarget(scope: LectureNotesScopeRecord): LecturePolicyTarget {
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

export class NotesService {
  constructor(
    private readonly store: NotesStore,
    private readonly auditService: AuditService,
    private readonly processingService?: ProcessingService,
  ) {}

  private async loadAuthorizedViewScope(
    actor: AuthenticatedUser,
    lectureId: string,
  ): Promise<LectureNotesScopeRecord> {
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
        message: "You do not have permission to view study notes for this lecture.",
      });
    }

    return scope;
  }

  private async loadAuthorizedEditScope(
    actor: AuthenticatedUser,
    lectureId: string,
  ): Promise<LectureNotesScopeRecord> {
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
        message: "You do not have permission to edit study notes for this lecture.",
      });
    }

    return scope;
  }

  async getNotes(
    actor: AuthenticatedUser,
    lectureId: string,
    requestedVersionId?: string,
  ): Promise<NotesDetailDto> {
    const scope = await this.loadAuthorizedViewScope(actor, lectureId);

    if (
      actor.role === "STUDENT" &&
      requestedVersionId !== undefined &&
      requestedVersionId !== scope.activeNotesVersionId
    ) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Students can only access the current published notes.",
      });
    }

    const detail = await this.store.findNotesDetail(
      lectureId,
      actor.role === "STUDENT" ? undefined : requestedVersionId,
    );
    if (!detail) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Structured notes have not been generated for this lecture yet.",
      });
    }

    return detail;
  }

  async listVersions(
    actor: AuthenticatedUser,
    lectureId: string,
  ): Promise<NotesVersionSummaryDto[]> {
    await this.loadAuthorizedEditScope(actor, lectureId);
    return this.store.listNotesVersions(lectureId);
  }

  async generateNotes(
    actor: AuthenticatedUser,
    lectureId: string,
    rawInput: unknown,
    meta: RequestClientMeta,
  ): Promise<LectureProcessingStateDto> {
    await this.loadAuthorizedEditScope(actor, lectureId);
    if (!this.processingService) {
      throw new AppError({
        statusCode: 503,
        code: "DEPENDENCY_UNAVAILABLE",
        message: "Background processing queue is unavailable.",
      });
    }

    const request: GenerateNotesRequest = GenerateNotesRequestSchema.parse(rawInput ?? {});
    const targetTranscript = await this.store.findTargetTranscriptVersionId(
      lectureId,
      request.transcriptVersionId,
    );
    if (!targetTranscript) {
      if (request.transcriptVersionId) {
        throw new AppError({
          statusCode: 404,
          code: "NOT_FOUND",
          message: "Specified transcript version was not found for this lecture.",
        });
      }
      throw new AppError({
        statusCode: 409,
        code: "CONFLICT",
        message: "A transcript is required before generating notes.",
      });
    }

    const currentNotes = await this.store.findNotesDetail(lectureId);
    if (currentNotes?.version.source === "TEACHER_EDIT" && !request.confirmOverwriteEdited) {
      throw new AppError({
        statusCode: 409,
        code: "CONFLICT",
        message:
          "Current notes were edited by a teacher. Confirm overwrite before regenerating notes.",
      });
    }

    return this.processingService.requestNotesGeneration(
      actor,
      lectureId,
      {
        transcriptVersionId: targetTranscript.id,
        targetLanguageMode: request.targetLanguageMode,
        confirmOverwriteEdited: request.confirmOverwriteEdited,
      },
      meta,
    );
  }

  async createVersion(
    actor: AuthenticatedUser,
    lectureId: string,
    rawInput: unknown,
    meta: RequestClientMeta,
  ): Promise<NotesDetailDto> {
    await this.loadAuthorizedEditScope(actor, lectureId);
    const request = CreateNotesVersionRequestSchema.parse(rawInput);
    const renderedMarkdown = renderStructuredNotesToMarkdown(request.content);

    const detail = await this.store.createVersionFromBase({
      lectureId,
      actorUserId: actor.id,
      request,
      renderedMarkdown,
    });

    await this.auditService.record({
      actorUserId: actor.id,
      action: "NOTES_VERSION_CREATED",
      resourceType: "NotesVersion",
      resourceId: detail.version.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        lectureId,
        baseVersionId: request.baseVersionId,
        versionNumber: detail.version.versionNumber,
        transcriptVersionId: detail.version.transcriptVersionId,
        makeCurrent: request.makeCurrent,
      },
    });

    return detail;
  }

  async updateCurrentNotes(
    actor: AuthenticatedUser,
    lectureId: string,
    rawInput: unknown,
    meta: RequestClientMeta,
  ): Promise<NotesDetailDto> {
    await this.loadAuthorizedEditScope(actor, lectureId);
    const request = UpdateNotesRequestSchema.parse(rawInput);
    const renderedMarkdown = renderStructuredNotesToMarkdown(request.content);

    const { detail, fromVersionNumber } = await this.store.updateCurrentAsNewVersion({
      lectureId,
      actorUserId: actor.id,
      request,
      renderedMarkdown,
    });

    await this.auditService.record({
      actorUserId: actor.id,
      action: "NOTES_UPDATED",
      resourceType: "NotesVersion",
      resourceId: detail.version.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        lectureId,
        fromVersionNumber,
        toVersionNumber: detail.version.versionNumber,
        transcriptVersionId: detail.version.transcriptVersionId,
      },
    });

    return detail;
  }
}
