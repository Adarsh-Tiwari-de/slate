import crypto from "node:crypto";
import {
  LectureProcessingJobPayloadSchema,
  OUTBOX_EVENT_PROCESSING_REQUESTED,
  type LectureProcessingJobPayload,
} from "@slate/contracts";
import type { Prisma, PrismaClient } from "@slate/database";
import type { Queue } from "bullmq";
import type { Logger } from "pino";

export interface OutboxReconcilerOptions {
  pollIntervalMs: number;
  maxAttempts: number;
  staleLeaseGraceMs?: number;
}

export class OutboxReconciler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private runningPass = false;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly queue: Queue<LectureProcessingJobPayload>,
    private readonly logger: Logger,
    private readonly options: OutboxReconcilerOptions,
  ) {}

  start(): void {
    if (this.timer) {
      return;
    }
    void this.reconcileOnce();
    this.timer = setInterval(() => {
      void this.reconcileOnce();
    }, this.options.pollIntervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async reconcileOnce(): Promise<{ dispatched: number; recoveredLeases: number }> {
    if (this.runningPass) {
      return { dispatched: 0, recoveredLeases: 0 };
    }
    this.runningPass = true;
    let dispatched = 0;
    let recoveredLeases = 0;

    try {
      recoveredLeases = await this.recoverExpiredLeases();
      dispatched = await this.dispatchPendingOutboxEvents();
    } catch (error) {
      this.logger.warn({ err: error }, "Outbox reconciliation pass failed");
    } finally {
      this.runningPass = false;
    }

    return { dispatched, recoveredLeases };
  }

  private async recoverExpiredLeases(): Promise<number> {
    const cutoff = new Date(Date.now() - (this.options.staleLeaseGraceMs ?? 0));
    const stalledRuns = await this.prisma.processingRun.findMany({
      where: {
        status: "RUNNING",
        leaseExpiresAt: { lt: cutoff },
      },
      orderBy: { updatedAt: "asc" },
      take: 10,
    });

    let recovered = 0;
    for (const run of stalledRuns) {
      try {
        const recreated = await this.prisma.$transaction(async (tx) => {
          const updated = await tx.processingRun.updateMany({
            where: {
              id: run.id,
              status: "RUNNING",
              leaseExpiresAt: { lt: cutoff },
            },
            data: {
              status: "QUEUED",
              currentStage: "QUEUED",
              leaseExpiresAt: null,
              workerId: null,
              stageMessage: "Recovered stalled run for retry",
            },
          });
          if (updated.count === 0) {
            return false;
          }

          await tx.lecture.update({
            where: { id: run.lectureId },
            data: { processingStatus: "QUEUED" },
          });

          const outboxEventId = crypto.randomUUID();
          const payload: LectureProcessingJobPayload = {
            outboxEventId,
            lectureId: run.lectureId,
            runId: run.id,
            triggerType: run.triggerType,
            requestedByUserId: run.createdByUserId,
          };

          await tx.outboxEvent.create({
            data: {
              id: outboxEventId,
              eventType: OUTBOX_EVENT_PROCESSING_REQUESTED,
              aggregateType: "PROCESSING_RUN",
              aggregateId: run.id,
              payload: payload as unknown as Prisma.InputJsonValue,
              status: "PENDING",
            },
          });
          return true;
        });

        if (recreated) {
          recovered += 1;
        }
      } catch (error) {
        this.logger.warn(
          { err: error, runId: run.id },
          "Failed recovering expired processing lease",
        );
      }
    }

    return recovered;
  }

  private async dispatchPendingOutboxEvents(): Promise<number> {
    const now = new Date();
    const pendingEvents = await this.prisma.outboxEvent.findMany({
      where: {
        status: "PENDING",
        eventType: OUTBOX_EVENT_PROCESSING_REQUESTED,
        nextAttemptAt: { lte: now },
      },
      orderBy: { createdAt: "asc" },
      take: 20,
    });

    let dispatched = 0;
    for (const event of pendingEvents) {
      const parsed = LectureProcessingJobPayloadSchema.safeParse(event.payload);
      if (!parsed.success) {
        await this.prisma.outboxEvent.updateMany({
          where: { id: event.id, status: "PENDING" },
          data: { status: "FAILED", lastError: "Malformed job payload" },
        });
        continue;
      }

      const payload = parsed.data;
      try {
        const run = await this.prisma.processingRun.findUnique({
          where: { id: payload.runId },
          select: { status: true },
        });

        if (run && run.status === "QUEUED") {
          await this.queue.add("process-lecture", payload, {
            jobId: payload.runId,
            attempts: this.options.maxAttempts,
            backoff: {
              type: "exponential",
              delay: 1500,
            },
            removeOnComplete: 200,
            removeOnFail: 200,
          });
        }

        const marked = await this.prisma.outboxEvent.updateMany({
          where: { id: event.id, status: "PENDING" },
          data: {
            status: "PUBLISHED",
            publishedAt: new Date(),
            lastError: null,
          },
        });
        if (marked.count > 0 && run && run.status === "QUEUED") {
          dispatched += 1;
        }
      } catch (error) {
        const nextAttempts = event.attempts + 1;
        const retryDelayMs = Math.min(60_000, 1000 * 2 ** Math.min(nextAttempts, 6));
        const safeErr =
          error instanceof Error ? error.message.replace(/[\r\n]+/g, " ").slice(0, 200) : "Error";

        await this.prisma.outboxEvent.updateMany({
          where: { id: event.id, status: "PENDING" },
          data:
            nextAttempts >= 10
              ? {
                  status: "FAILED",
                  attempts: nextAttempts,
                  lastError: safeErr,
                }
              : {
                  attempts: nextAttempts,
                  nextAttemptAt: new Date(Date.now() + retryDelayMs),
                  lastError: safeErr,
                },
        });
      }
    }

    return dispatched;
  }
}
