import os from "node:os";
import {
  buildLectureProgressChannel,
  LECTURE_PROCESSING_QUEUE_NAME,
  LectureProcessingJobPayloadSchema,
  type LectureProcessingJobPayload,
  type LectureProcessingStatus,
  type ProcessingProgressEvent,
  type ProcessingRunStatus,
} from "@slate/contracts";
import type { PrismaClient } from "@slate/database";
import { canTransitionProcessingStatus } from "@slate/domain";
import { Queue, Worker, type Job } from "bullmq";
import { Redis } from "ioredis";
import type { Logger } from "pino";
import { OutboxReconciler } from "./outbox-reconciler.js";
import {
  CancellationRequestedError,
  ProcessingStageError,
  type LecturePipelineProcessor,
} from "./pipeline.js";

function sanitizeSafeErrorMessage(error: unknown): { errorCode: string; message: string } {
  const errorCode =
    error instanceof ProcessingStageError ? error.errorCode : "INTERNAL_PROCESSING_ERROR";
  const raw =
    error instanceof Error ? error.message : "Processing failed due to an internal error.";
  const collapsed = raw
    .replace(/(postgresql|postgres|redis|rediss|http|https):\/\/\S+/gi, "[redacted-url]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted-secret]")
    .replace(/\bsk-[A-Za-z0-9_-]{6,}\b/g, "[redacted-secret]")
    .replace(/(api_?key|secret|token|password|passphrase)\s*[:=]\s*\S+/gi, "$1=[redacted-secret]")
    .replace(/[\r\n\t]+/g, " ")
    .trim();
  const safe = collapsed.slice(0, 200) || "Processing failed due to an internal error.";
  return { errorCode, message: safe };
}

export interface SlateProcessingWorkerOptions {
  redisUrl: string;
  queuePrefix: string;
  concurrency: number;
  maxAttempts: number;
  outboxPollIntervalMs: number;
  leaseDurationMs?: number;
  workerId?: string;
}

export class SlateProcessingWorker {
  readonly workerId: string;
  private readonly leaseDurationMs: number;
  private readonly queueConnection: Redis;
  private readonly workerConnection: Redis;
  private readonly publisherRedis: Redis;
  readonly queue: Queue<LectureProcessingJobPayload>;
  readonly worker: Worker<LectureProcessingJobPayload>;
  readonly reconciler: OutboxReconciler;
  private closed = false;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly pipelineProcessor: LecturePipelineProcessor,
    private readonly logger: Logger,
    private readonly options: SlateProcessingWorkerOptions,
  ) {
    this.workerId = options.workerId ?? `${os.hostname()}-${process.pid}`;
    this.leaseDurationMs = options.leaseDurationMs ?? 5 * 60_000;

    this.queueConnection = new Redis(options.redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });
    this.workerConnection = new Redis(options.redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });
    this.publisherRedis = new Redis(options.redisUrl, {
      maxRetriesPerRequest: 2,
      enableOfflineQueue: false,
    });

    this.queueConnection.on("error", (err) => {
      if (!this.closed) this.logger.warn({ err }, "Worker queue Redis connection error");
    });
    this.workerConnection.on("error", (err) => {
      if (!this.closed) this.logger.warn({ err }, "Worker consumer Redis connection error");
    });
    this.publisherRedis.on("error", (err) => {
      if (!this.closed) this.logger.warn({ err }, "Worker publisher Redis connection error");
    });

    this.queue = new Queue<LectureProcessingJobPayload>(LECTURE_PROCESSING_QUEUE_NAME, {
      connection: this.queueConnection,
      prefix: options.queuePrefix,
    });

    this.worker = new Worker<LectureProcessingJobPayload>(
      LECTURE_PROCESSING_QUEUE_NAME,
      async (job) => this.handleJob(job),
      {
        connection: this.workerConnection,
        prefix: options.queuePrefix,
        concurrency: options.concurrency,
      },
    );

    this.worker.on("failed", (job, error) => {
      this.logger.warn(
        {
          jobId: job?.id,
          runId: job?.data?.runId,
          lectureId: job?.data?.lectureId,
          attemptsMade: job?.attemptsMade,
          err: error.message,
        },
        "Lecture processing job failed attempt",
      );
    });

    this.reconciler = new OutboxReconciler(prisma, this.queue, logger, {
      pollIntervalMs: options.outboxPollIntervalMs,
      maxAttempts: options.maxAttempts,
    });
  }

  async start(): Promise<void> {
    await this.worker.waitUntilReady();
    this.reconciler.start();
    this.logger.info(
      {
        workerId: this.workerId,
        queue: LECTURE_PROCESSING_QUEUE_NAME,
        concurrency: this.options.concurrency,
      },
      "Slate worker listening for lecture processing jobs",
    );
  }

  async stop(): Promise<void> {
    this.closed = true;
    this.reconciler.stop();
    await this.worker.close().catch(() => {});
    await this.queue.close().catch(() => {});
    this.workerConnection.disconnect();
    this.queueConnection.disconnect();
    this.publisherRedis.disconnect();
  }

  private async publishEvent(event: ProcessingProgressEvent): Promise<void> {
    if (this.closed) {
      return;
    }
    const channel = buildLectureProgressChannel(this.options.queuePrefix, event.lectureId);
    await this.publisherRedis.publish(channel, JSON.stringify(event)).catch((err: unknown) => {
      this.logger.warn(
        { err, lectureId: event.lectureId },
        "Failed publishing worker progress event",
      );
    });
  }

  private async handleJob(job: Job<LectureProcessingJobPayload>): Promise<void> {
    const payload = LectureProcessingJobPayloadSchema.parse(job.data);
    const attemptNumber = job.attemptsMade + 1;
    const maxAttempts = job.opts.attempts ?? this.options.maxAttempts;

    const existingRun = await this.prisma.processingRun.findUnique({
      where: { id: payload.runId },
      include: {
        lecture: {
          select: { processingStatus: true },
        },
      },
    });
    if (!existingRun) {
      return;
    }
    if (existingRun.status === "CANCELLED" || existingRun.status === "SUCCEEDED") {
      return;
    }

    const leaseExpiry = new Date(Date.now() + this.leaseDurationMs);
    const startedAt = existingRun.startedAt ?? new Date();
    const claimed = await this.prisma.processingRun.updateMany({
      where: {
        id: payload.runId,
        status: { in: ["QUEUED", "RUNNING"] },
      },
      data: {
        status: "RUNNING",
        workerId: this.workerId,
        leaseExpiresAt: leaseExpiry,
        startedAt,
        attemptCount: attemptNumber,
        errorCode: null,
        safeErrorMessage: null,
      },
    });
    if (claimed.count === 0) {
      return;
    }

    const throwIfCancelled = async (): Promise<void> => {
      const current = await this.prisma.processingRun.findUnique({
        where: { id: payload.runId },
        select: { status: true },
      });
      if (!current || current.status === "CANCELLED") {
        throw new CancellationRequestedError();
      }
    };

    const updateStage = async (input: {
      stage: LectureProcessingStatus;
      runStatus: ProcessingRunStatus;
      progressPercent: number | null;
      stageMessage: string;
      finishedAt?: Date | null;
      clearLease?: boolean;
      errorCode?: string | null;
      safeErrorMessage?: string | null;
    }): Promise<void> => {
      const now = new Date();
      await this.prisma.$transaction(async (tx) => {
        await tx.processingRun.update({
          where: { id: payload.runId },
          data: {
            status: input.runStatus,
            currentStage: input.stage,
            progressPercent: input.progressPercent,
            stageMessage: input.stageMessage,
            leaseExpiresAt: input.clearLease ? null : new Date(Date.now() + this.leaseDurationMs),
            finishedAt: input.finishedAt ?? undefined,
            errorCode: input.errorCode,
            safeErrorMessage: input.safeErrorMessage,
          },
        });

        await tx.lecture.update({
          where: { id: payload.lectureId },
          data: { processingStatus: input.stage },
        });
      });

      await this.publishEvent({
        lectureId: payload.lectureId,
        runId: payload.runId,
        processingStatus: input.stage,
        runStatus: input.runStatus,
        currentStage: input.stage,
        progressPercent: input.progressPercent,
        stageMessage: input.stageMessage,
        attemptCount: attemptNumber,
        errorCode: input.errorCode ?? null,
        safeErrorMessage: input.safeErrorMessage ?? null,
        timestamp: now.toISOString(),
      });
    };

    try {
      await this.pipelineProcessor.processRun({
        lectureId: payload.lectureId,
        runId: payload.runId,
        triggerType: payload.triggerType,
        attemptNumber,
        throwIfCancelled,
        reportProgress: async (update) => {
          await throwIfCancelled();
          const currentLecture = await this.prisma.lecture.findUnique({
            where: { id: payload.lectureId },
            select: { processingStatus: true },
          });
          const fromStage = (currentLecture?.processingStatus ??
            "QUEUED") as LectureProcessingStatus;
          if (
            fromStage !== update.stage &&
            !canTransitionProcessingStatus(fromStage, update.stage)
          ) {
            throw new ProcessingStageError(
              "INVALID_STATE_TRANSITION",
              `Invalid transition from ${fromStage} to ${update.stage}`,
            );
          }

          await updateStage({
            stage: update.stage,
            runStatus: "RUNNING",
            progressPercent: update.progressPercent,
            stageMessage: update.stageMessage,
          });
        },
      });

      await throwIfCancelled();

      await updateStage({
        stage: "REVIEW_REQUIRED",
        runStatus: "SUCCEEDED",
        progressPercent: 100,
        stageMessage: "Processing finished — waiting for teacher review",
        finishedAt: new Date(),
        clearLease: true,
        errorCode: null,
        safeErrorMessage: null,
      });

      await this.emitOwnerNotification(payload.lectureId, {
        type: "PROCESSING_READY",
        title: "Lecture ready for review",
        bodyFactory: (lectureTitle) =>
          `"${lectureTitle}" finished processing and is awaiting your review before publication.`,
      });
    } catch (error) {
      if (error instanceof CancellationRequestedError) {
        const finishedAt = new Date();
        await this.prisma.$transaction(async (tx) => {
          await tx.processingRun.update({
            where: { id: payload.runId },
            data: {
              status: "CANCELLED",
              currentStage: "CANCELLED",
              leaseExpiresAt: null,
              finishedAt,
              stageMessage: "Processing cancelled.",
            },
          });
          await tx.lecture.update({
            where: { id: payload.lectureId },
            data: { processingStatus: "CANCELLED" },
          });
        });

        await this.publishEvent({
          lectureId: payload.lectureId,
          runId: payload.runId,
          processingStatus: "CANCELLED",
          runStatus: "CANCELLED",
          currentStage: "CANCELLED",
          progressPercent: null,
          stageMessage: "Processing cancelled.",
          attemptCount: attemptNumber,
          errorCode: null,
          safeErrorMessage: null,
          timestamp: finishedAt.toISOString(),
        });
        return;
      }

      const safeErr = sanitizeSafeErrorMessage(error);
      const isFinalAttempt = attemptNumber >= maxAttempts;

      if (!isFinalAttempt) {
        await this.prisma.processingRun.update({
          where: { id: payload.runId },
          data: {
            status: "QUEUED",
            currentStage: "QUEUED",
            leaseExpiresAt: null,
            stageMessage: `Retrying after transient failure (attempt ${attemptNumber}/${maxAttempts})`,
            errorCode: safeErr.errorCode,
            safeErrorMessage: safeErr.message,
          },
        });
        await this.prisma.lecture.update({
          where: { id: payload.lectureId },
          data: { processingStatus: "QUEUED" },
        });
        await this.publishEvent({
          lectureId: payload.lectureId,
          runId: payload.runId,
          processingStatus: "QUEUED",
          runStatus: "QUEUED",
          currentStage: "QUEUED",
          progressPercent: 0,
          stageMessage: `Retrying after transient failure (attempt ${attemptNumber}/${maxAttempts})`,
          attemptCount: attemptNumber,
          errorCode: safeErr.errorCode,
          safeErrorMessage: safeErr.message,
          timestamp: new Date().toISOString(),
        });
      } else {
        await updateStage({
          stage: "FAILED",
          runStatus: "FAILED",
          progressPercent: null,
          stageMessage: safeErr.message,
          finishedAt: new Date(),
          clearLease: true,
          errorCode: safeErr.errorCode,
          safeErrorMessage: safeErr.message,
        });

        await this.emitOwnerNotification(payload.lectureId, {
          type: "PROCESSING_FAILED",
          title: "Lecture processing failed",
          bodyFactory: (lectureTitle) =>
            `"${lectureTitle}" failed during processing: ${safeErr.message}`,
        });
      }

      throw error;
    }
  }

  private async emitOwnerNotification(
    lectureId: string,
    input: { type: string; title: string; bodyFactory: (lectureTitle: string) => string },
  ): Promise<void> {
    try {
      const lecture = await this.prisma.lecture.findUnique({
        where: { id: lectureId },
        select: { ownerTeacherId: true, title: true },
      });
      if (!lecture) return;
      await this.prisma.notification.create({
        data: {
          userId: lecture.ownerTeacherId,
          type: input.type,
          title: input.title,
          body: input.bodyFactory(lecture.title),
          resourceType: "lecture",
          resourceId: lectureId,
        },
      });
    } catch (err) {
      this.logger.warn(
        { lectureId, error: err instanceof Error ? err.message : "Unknown error" },
        "Failed to persist teacher processing notification",
      );
    }
  }
}
