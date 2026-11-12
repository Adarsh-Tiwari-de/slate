import crypto from "node:crypto";
import type {
  AdminJobSummaryDto,
  AdminJobsListQuery,
  LectureProcessingJobPayload,
  LectureProcessingStateDto,
  LectureProcessingStatus,
  LecturePublicationStatus,
  ProcessingProgressEvent,
  ProcessingRunDto,
  ProcessingTriggerType,
  RetryLectureProcessingRequest,
} from "@slate/contracts";
import {
  canEditLectureContent,
  canTransitionProcessingStatus,
  canViewLecture,
  type LecturePolicyTarget,
} from "@slate/domain";
import type { Logger } from "pino";
import { AppError } from "../lib/errors.js";
import type { ProcessingQueueClient } from "../lib/processing-queue.js";
import type { AuthenticatedUser } from "../types/express.d.ts";
import type { AuditService } from "./audit-service.js";
import type { RequestClientMeta } from "./auth-service.js";

export interface LectureProcessingScopeRecord {
  id: string;
  ownerTeacherId: string;
  subjectId: string;
  courseId: string;
  semesterId: string;
  processingStatus: LectureProcessingStatus;
  publicationStatus: LecturePublicationStatus;
  deletedAt: Date | null;
  purgeAfter: Date | null;
  isTeacherAssigned: boolean;
  isStudentEnrolled: boolean;
  latestRun: ProcessingRunDto | null;
  runs: ProcessingRunDto[];
}

export interface ProcessingStore {
  findLectureScopeForActor(
    lectureId: string,
    actorUserId: string,
  ): Promise<LectureProcessingScopeRecord | null>;
  createRetryRunWithOutbox(input: {
    lectureId: string;
    runId: string;
    outboxEventId: string;
    triggerType: ProcessingTriggerType;
    requestedByUserId: string;
    stageMessage: string;
    providerSnapshot?: Record<string, unknown>;
  }): Promise<{
    run: ProcessingRunDto;
    job: LectureProcessingJobPayload;
    lectureProcessingStatus: LectureProcessingStatus;
  }>;
  cancelActiveProcessingRun(input: { lectureId: string; cancelledByUserId: string }): Promise<{
    run: ProcessingRunDto;
    lectureProcessingStatus: LectureProcessingStatus;
  } | null>;
  markOutboxPublished(outboxEventId: string): Promise<void>;
  listAdminJobs(query: AdminJobsListQuery): Promise<AdminJobSummaryDto[]>;
  findAdminJobById(runId: string): Promise<AdminJobSummaryDto | null>;
}

function toTarget(scope: LectureProcessingScopeRecord): LecturePolicyTarget {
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

function buildSnapshotEvent(scope: LectureProcessingScopeRecord): ProcessingProgressEvent | null {
  const run = scope.latestRun;
  if (!run) {
    return null;
  }
  return {
    lectureId: scope.id,
    runId: run.id,
    processingStatus: scope.processingStatus,
    runStatus: run.status,
    currentStage: run.currentStage,
    progressPercent: run.progressPercent,
    stageMessage: run.stageMessage,
    attemptCount: run.attemptCount,
    errorCode: run.errorCode,
    safeErrorMessage: run.safeErrorMessage,
    timestamp: run.updatedAt,
  };
}

export class ProcessingService {
  constructor(
    private readonly store: ProcessingStore,
    private readonly queueClient: ProcessingQueueClient,
    private readonly auditService: AuditService,
    private readonly logger: Logger,
  ) {}

  async dispatchEnqueuedRun(
    job: LectureProcessingJobPayload,
    runSnapshot?: {
      processingStatus: LectureProcessingStatus;
      stageMessage: string | null;
      timestamp?: string;
    },
  ): Promise<void> {
    try {
      await this.queueClient.enqueueProcessingRun(job);
      await this.store.markOutboxPublished(job.outboxEventId);
    } catch (error) {
      // Outbox row remains PENDING so the worker reconciler will enqueue it reliably.
      this.logger.warn(
        { err: error, lectureId: job.lectureId, runId: job.runId },
        "Immediate queue dispatch failed; outbox reconciler will retry",
      );
    }

    try {
      await this.queueClient.publishProgressEvent({
        lectureId: job.lectureId,
        runId: job.runId,
        processingStatus: runSnapshot?.processingStatus ?? "QUEUED",
        runStatus: "QUEUED",
        currentStage: "QUEUED",
        progressPercent: 0,
        stageMessage: runSnapshot?.stageMessage ?? "Queued for audio processing",
        attemptCount: 0,
        errorCode: null,
        safeErrorMessage: null,
        timestamp: runSnapshot?.timestamp ?? new Date().toISOString(),
      });
    } catch (error) {
      this.logger.warn(
        { err: error, lectureId: job.lectureId, runId: job.runId },
        "Initial progress publish failed",
      );
    }
  }

  private async loadAuthorizedViewScope(
    actor: AuthenticatedUser,
    lectureId: string,
  ): Promise<LectureProcessingScopeRecord> {
    const scope = await this.store.findLectureScopeForActor(lectureId, actor.id);
    if (!scope || scope.deletedAt !== null || scope.publicationStatus === "TRASHED") {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Lecture not found.",
      });
    }

    const allowed = canViewLecture(actor, toTarget(scope), {
      isAssignedToLectureScope: scope.isTeacherAssigned,
      isEnrolledInLectureScope: scope.isStudentEnrolled,
    });
    if (!allowed) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "You do not have permission to view this lecture.",
      });
    }

    return scope;
  }

  private async loadAuthorizedEditScope(
    actor: AuthenticatedUser,
    lectureId: string,
  ): Promise<LectureProcessingScopeRecord> {
    const scope = await this.store.findLectureScopeForActor(lectureId, actor.id);
    if (!scope || scope.deletedAt !== null || scope.publicationStatus === "TRASHED") {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Lecture not found.",
      });
    }

    const allowed = canEditLectureContent(actor, toTarget(scope), {
      isAssignedToLectureScope: scope.isTeacherAssigned,
      isEnrolledInLectureScope: scope.isStudentEnrolled,
    });
    if (!allowed) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "You do not have permission to modify processing for this lecture.",
      });
    }

    return scope;
  }

  async getLectureProcessingState(
    actor: AuthenticatedUser,
    lectureId: string,
  ): Promise<LectureProcessingStateDto> {
    const scope = await this.loadAuthorizedViewScope(actor, lectureId);
    return {
      lectureId: scope.id,
      processingStatus: scope.processingStatus,
      latestRun: scope.latestRun,
      runs: scope.runs,
    };
  }

  async authorizeEventSubscription(
    actor: AuthenticatedUser,
    lectureId: string,
  ): Promise<{
    initialEvent: ProcessingProgressEvent | null;
    subscribe: (onEvent: (event: ProcessingProgressEvent) => void) => Promise<() => Promise<void>>;
  }> {
    const scope = await this.loadAuthorizedViewScope(actor, lectureId);
    return {
      initialEvent: buildSnapshotEvent(scope),
      subscribe: (onEvent) => this.queueClient.subscribeLectureEvents(lectureId, onEvent),
    };
  }

  async retryLectureProcessing(
    actor: AuthenticatedUser,
    lectureId: string,
    input: RetryLectureProcessingRequest,
    meta: RequestClientMeta,
  ): Promise<LectureProcessingStateDto> {
    const scope = await this.loadAuthorizedEditScope(actor, lectureId);
    return this.executeRetry(
      actor,
      scope,
      input.scope === "NOTES_ONLY" ? "REPROCESS_NOTES" : null,
      meta,
    );
  }

  async requestNotesGeneration(
    actor: AuthenticatedUser,
    lectureId: string,
    notesRequest: {
      transcriptVersionId?: string;
      targetLanguageMode: "SOURCE" | "ENGLISH";
      confirmOverwriteEdited: boolean;
    },
    meta: RequestClientMeta,
  ): Promise<LectureProcessingStateDto> {
    const scope = await this.loadAuthorizedEditScope(actor, lectureId);
    return this.executeRetry(
      actor,
      scope,
      "REPROCESS_NOTES",
      meta,
      "LECTURE_NOTES_GENERATION_REQUESTED",
      { notesRequest },
    );
  }

  private async executeRetry(
    actor: AuthenticatedUser,
    scope: LectureProcessingScopeRecord,
    explicitTrigger: ProcessingTriggerType | null,
    meta: RequestClientMeta,
    auditAction = "LECTURE_PROCESSING_RETRIED",
    providerSnapshot?: Record<string, unknown>,
  ): Promise<LectureProcessingStateDto> {
    const hasActiveRun = scope.runs.some(
      (run) => run.status === "QUEUED" || run.status === "RUNNING",
    );
    if (hasActiveRun) {
      throw new AppError({
        statusCode: 409,
        code: "CONFLICT",
        message: "Processing is already active for this lecture.",
      });
    }

    if (!canTransitionProcessingStatus(scope.processingStatus, "QUEUED")) {
      throw new AppError({
        statusCode: 409,
        code: "CONFLICT",
        message: `Cannot queue processing while lecture is in ${scope.processingStatus} state.`,
      });
    }

    const triggerType: ProcessingTriggerType =
      explicitTrigger ??
      (scope.processingStatus === "FAILED" || scope.processingStatus === "CANCELLED"
        ? "RETRY"
        : "REPROCESS_ALL");

    const runId = crypto.randomUUID();
    const outboxEventId = crypto.randomUUID();
    const stageMessage =
      triggerType === "RETRY"
        ? "Re-queued for audio processing"
        : triggerType === "REPROCESS_NOTES"
          ? "Queued for notes regeneration"
          : "Queued for full lecture reprocessing";

    const created = await this.store.createRetryRunWithOutbox({
      lectureId: scope.id,
      runId,
      outboxEventId,
      triggerType,
      requestedByUserId: actor.id,
      stageMessage,
      providerSnapshot,
    });

    await this.auditService.record({
      actorUserId: actor.id,
      action: auditAction,
      resourceType: "processing_run",
      resourceId: created.run.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        lectureId: scope.id,
        triggerType,
        previousProcessingStatus: scope.processingStatus,
      },
    });

    await this.dispatchEnqueuedRun(created.job, {
      processingStatus: created.lectureProcessingStatus,
      stageMessage: created.run.stageMessage,
      timestamp: created.run.createdAt,
    });

    const refreshed = await this.store.findLectureScopeForActor(scope.id, actor.id);
    if (!refreshed) {
      return {
        lectureId: scope.id,
        processingStatus: created.lectureProcessingStatus,
        latestRun: created.run,
        runs: [created.run, ...scope.runs],
      };
    }

    return {
      lectureId: refreshed.id,
      processingStatus: refreshed.processingStatus,
      latestRun: refreshed.latestRun,
      runs: refreshed.runs,
    };
  }

  async cancelLectureProcessing(
    actor: AuthenticatedUser,
    lectureId: string,
    meta: RequestClientMeta,
  ): Promise<LectureProcessingStateDto> {
    const scope = await this.loadAuthorizedEditScope(actor, lectureId);
    if (!canTransitionProcessingStatus(scope.processingStatus, "CANCELLED")) {
      throw new AppError({
        statusCode: 409,
        code: "CONFLICT",
        message: "Lecture has no active processing run to cancel.",
      });
    }

    const cancelled = await this.store.cancelActiveProcessingRun({
      lectureId: scope.id,
      cancelledByUserId: actor.id,
    });
    if (!cancelled) {
      throw new AppError({
        statusCode: 409,
        code: "CONFLICT",
        message: "Lecture has no active processing run to cancel.",
      });
    }

    await this.queueClient.removeQueuedRun(cancelled.run.id).catch(() => {});

    await this.queueClient
      .publishProgressEvent({
        lectureId: scope.id,
        runId: cancelled.run.id,
        processingStatus: "CANCELLED",
        runStatus: "CANCELLED",
        currentStage: "CANCELLED",
        progressPercent: cancelled.run.progressPercent,
        stageMessage: cancelled.run.stageMessage,
        attemptCount: cancelled.run.attemptCount,
        errorCode: null,
        safeErrorMessage: null,
        timestamp: new Date().toISOString(),
      })
      .catch(() => {});

    await this.auditService.record({
      actorUserId: actor.id,
      action: "LECTURE_PROCESSING_CANCELLED",
      resourceType: "processing_run",
      resourceId: cancelled.run.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        lectureId: scope.id,
      },
    });

    const refreshed = await this.store.findLectureScopeForActor(scope.id, actor.id);
    return {
      lectureId: scope.id,
      processingStatus: refreshed?.processingStatus ?? cancelled.lectureProcessingStatus,
      latestRun: refreshed?.latestRun ?? cancelled.run,
      runs: refreshed?.runs ?? [cancelled.run],
    };
  }

  async listAdminJobs(query: AdminJobsListQuery): Promise<AdminJobSummaryDto[]> {
    return this.store.listAdminJobs(query);
  }

  async getAdminJob(runId: string): Promise<AdminJobSummaryDto> {
    const job = await this.store.findAdminJobById(runId);
    if (!job) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Processing job not found.",
      });
    }
    return job;
  }

  async retryAdminJob(
    actor: AuthenticatedUser,
    runId: string,
    meta: RequestClientMeta,
  ): Promise<LectureProcessingStateDto> {
    const job = await this.getAdminJob(runId);
    if (job.status === "QUEUED" || job.status === "RUNNING") {
      throw new AppError({
        statusCode: 409,
        code: "CONFLICT",
        message: "Processing job is already active.",
      });
    }
    const scope = await this.loadAuthorizedEditScope(actor, job.lectureId);
    return this.executeRetry(actor, scope, null, meta, "ADMIN_JOB_RETRIED");
  }
}
