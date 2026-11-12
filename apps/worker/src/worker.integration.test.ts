import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseAppConfig } from "@slate/config";
import {
  buildLectureProgressChannel,
  OUTBOX_EVENT_PROCESSING_REQUESTED,
  ProcessingProgressEventSchema,
  type ProcessingProgressEvent,
} from "@slate/contracts";
import { createDatabaseConnection, type DatabaseConnection, type Prisma } from "@slate/database";
import { config as loadDotenv } from "dotenv";
import { Redis } from "ioredis";
import pino from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DefaultMilestone4PipelineProcessor,
  ProcessingStageError,
  type LecturePipelineProcessor,
} from "./pipeline.js";
import { SlateProcessingWorker } from "./processing-worker.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadDotenv({ path: path.resolve(__dirname, "../../../.env") });

async function waitFor<T>(
  check: () => Promise<T | null | undefined>,
  timeoutMs = 15_000,
  intervalMs = 100,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await check();
    if (val !== null && val !== undefined) {
      return val;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
}

describe("Worker + Outbox + BullMQ + Valkey integration", () => {
  let db: DatabaseConnection;
  let redisSub: Redis;
  const uniquePrefix = `slate_wtest_${Date.now()}`;
  const testCourseCode = `WTEST-${Date.now()}`;
  const testTeacherEmail = `worker-int-${Date.now()}@slate.local`;

  let teacherId = "";
  let courseId = "";
  let semesterId = "";
  let subjectId = "";

  beforeAll(async () => {
    const config = parseAppConfig(process.env);
    db = createDatabaseConnection(config.databaseUrl);
    redisSub = new Redis(config.redisUrl, { maxRetriesPerRequest: null });

    const teacher = await db.prisma.user.create({
      data: {
        email: testTeacherEmail,
        displayName: "Worker Int Teacher",
        passwordHash: "not-used-in-worker-test",
        role: "TEACHER",
        status: "ACTIVE",
        mustChangePassword: false,
      },
    });
    teacherId = teacher.id;

    const course = await db.prisma.course.create({
      data: { code: testCourseCode, title: "Worker Test Course" },
    });
    courseId = course.id;

    const semester = await db.prisma.semester.create({
      data: { courseId, code: "2026-W", name: "Worker Sem", isActive: true },
    });
    semesterId = semester.id;

    const subject = await db.prisma.subject.create({
      data: { semesterId, code: "W101", title: "Async Queues" },
    });
    subjectId = subject.id;
  });

  afterAll(async () => {
    if (db) {
      await db.prisma.outboxEvent
        .deleteMany({
          where: {
            aggregateId: {
              in: (
                await db.prisma.processingRun.findMany({
                  where: { lecture: { courseId } },
                  select: { id: true },
                })
              ).map((r) => r.id),
            },
          },
        })
        .catch(() => {});
      await db.prisma.notification.deleteMany({ where: { userId: teacherId } }).catch(() => {});
      await db.prisma.lecture.deleteMany({ where: { courseId } }).catch(() => {});
      await db.prisma.subject.deleteMany({ where: { id: subjectId } }).catch(() => {});
      await db.prisma.semester.deleteMany({ where: { id: semesterId } }).catch(() => {});
      await db.prisma.course.deleteMany({ where: { id: courseId } }).catch(() => {});
      await db.prisma.user.deleteMany({ where: { id: teacherId } }).catch(() => {});
      await db.disconnect();
    }
    if (redisSub) {
      redisSub.disconnect();
    }
  });

  it("reconciles pending outbox events, emits live Redis stage events, retries transient errors, and recovers expired leases", async () => {
    const config = parseAppConfig(process.env);
    const logger = pino({ level: "silent" });

    // Create lecture #1 with PENDING outbox row (testing crash between DB commit and immediate enqueue)
    const lecture1Id = crypto.randomUUID();
    const run1Id = crypto.randomUUID();
    const outbox1Id = crypto.randomUUID();

    await db.prisma.lecture.create({
      data: {
        id: lecture1Id,
        title: "Outbox Reconciliation Lecture",
        languageHint: "HINGLISH",
        courseId,
        semesterId,
        subjectId,
        ownerTeacherId: teacherId,
        processingStatus: "QUEUED",
        publicationStatus: "DRAFT",
        durationMs: 12000,
      },
    });
    await db.prisma.processingRun.create({
      data: {
        id: run1Id,
        lectureId: lecture1Id,
        triggerType: "INITIAL_UPLOAD",
        status: "QUEUED",
        currentStage: "QUEUED",
        progressPercent: 0,
        stageMessage: "Queued",
        createdByUserId: teacherId,
      },
    });
    await db.prisma.outboxEvent.create({
      data: {
        id: outbox1Id,
        eventType: OUTBOX_EVENT_PROCESSING_REQUESTED,
        aggregateType: "PROCESSING_RUN",
        aggregateId: run1Id,
        payload: {
          outboxEventId: outbox1Id,
          lectureId: lecture1Id,
          runId: run1Id,
          triggerType: "INITIAL_UPLOAD",
          requestedByUserId: teacherId,
        } satisfies Record<string, unknown> as Prisma.InputJsonValue,
        status: "PENDING",
      },
    });

    const receivedEvents: ProcessingProgressEvent[] = [];
    const channel1 = buildLectureProgressChannel(uniquePrefix, lecture1Id);
    await redisSub.subscribe(channel1);
    redisSub.on("message", (ch, msg) => {
      if (ch === channel1) {
        const parsed = ProcessingProgressEventSchema.safeParse(JSON.parse(msg));
        if (parsed.success) {
          receivedEvents.push(parsed.data);
        }
      }
    });

    // Flaky processor fails on first attempt of lecture2, succeeds on second!
    const lecture2Id = crypto.randomUUID();
    const run2Id = crypto.randomUUID();
    const outbox2Id = crypto.randomUUID();
    let lecture2FailCount = 0;

    const flakyOrNormalProcessor: LecturePipelineProcessor = {
      async processRun(ctx) {
        if (ctx.lectureId === lecture2Id && lecture2FailCount === 0) {
          lecture2FailCount += 1;
          await ctx.reportProgress({
            stage: "PREPROCESSING",
            progressPercent: 15,
            stageMessage: "Attempting preprocessing",
          });
          throw new ProcessingStageError(
            "TRANSIENT_WORKER_GLITCH",
            "Simulated first-attempt crash",
          );
        }
        const delegate = new DefaultMilestone4PipelineProcessor({ stageDelayMs: 25 });
        await delegate.processRun(ctx);
      },
    };

    const worker = new SlateProcessingWorker(db.prisma, flakyOrNormalProcessor, logger, {
      redisUrl: config.redisUrl,
      queuePrefix: uniquePrefix,
      concurrency: 2,
      maxAttempts: 3,
      outboxPollIntervalMs: 150,
    });

    try {
      await worker.start();

      // Lecture 1: reconciled via outbox -> REVIEW_REQUIRED + stage pubsub events
      const completedRun1 = await waitFor(async () => {
        const r = await db.prisma.processingRun.findUnique({ where: { id: run1Id } });
        return r?.status === "SUCCEEDED" ? r : null;
      });
      expect(completedRun1.currentStage).toBe("REVIEW_REQUIRED");
      expect(completedRun1.progressPercent).toBe(100);

      const readyNotification = await waitFor(async () =>
        db.prisma.notification.findFirst({
          where: { userId: teacherId, resourceId: lecture1Id, type: "PROCESSING_READY" },
        }),
      );
      expect(readyNotification.readAt).toBeNull();

      const outbox1Row = await db.prisma.outboxEvent.findUnique({ where: { id: outbox1Id } });
      expect(outbox1Row?.status).toBe("PUBLISHED");

      const stagesSeen = receivedEvents.map((e) => e.currentStage);
      expect(stagesSeen).toContain("PREPROCESSING");
      expect(stagesSeen).toContain("TRANSCRIBING");
      expect(stagesSeen).toContain("DIARIZING");
      expect(stagesSeen).toContain("GENERATING_NOTES");
      expect(stagesSeen).toContain("REVIEW_REQUIRED");

      // Lecture 2: fails attempt 1 -> retries cleanly via BullMQ exponential backoff -> succeeds on attempt 2
      await db.prisma.lecture.create({
        data: {
          id: lecture2Id,
          title: "Retry Resilience Lecture",
          languageHint: "EN",
          courseId,
          semesterId,
          subjectId,
          ownerTeacherId: teacherId,
          processingStatus: "QUEUED",
          publicationStatus: "DRAFT",
        },
      });
      await db.prisma.processingRun.create({
        data: {
          id: run2Id,
          lectureId: lecture2Id,
          triggerType: "INITIAL_UPLOAD",
          status: "QUEUED",
          currentStage: "QUEUED",
          progressPercent: 0,
          createdByUserId: teacherId,
        },
      });
      await db.prisma.outboxEvent.create({
        data: {
          id: outbox2Id,
          eventType: OUTBOX_EVENT_PROCESSING_REQUESTED,
          aggregateType: "PROCESSING_RUN",
          aggregateId: run2Id,
          payload: {
            outboxEventId: outbox2Id,
            lectureId: lecture2Id,
            runId: run2Id,
            triggerType: "INITIAL_UPLOAD",
            requestedByUserId: teacherId,
          } satisfies Record<string, unknown> as Prisma.InputJsonValue,
          status: "PENDING",
        },
      });

      const completedRun2 = await waitFor(async () => {
        const r = await db.prisma.processingRun.findUnique({ where: { id: run2Id } });
        return r?.status === "SUCCEEDED" ? r : null;
      }, 20_000);
      expect(completedRun2.attemptCount).toBe(2);

      // Lecture 3: simulates worker process dying with expired RUNNING lease -> reconciler recovers & finishes!
      const lecture3Id = crypto.randomUUID();
      const run3Id = crypto.randomUUID();
      await db.prisma.lecture.create({
        data: {
          id: lecture3Id,
          title: "Expired Lease Recovery Lecture",
          languageHint: "HI",
          courseId,
          semesterId,
          subjectId,
          ownerTeacherId: teacherId,
          processingStatus: "TRANSCRIBING",
          publicationStatus: "DRAFT",
        },
      });
      await db.prisma.processingRun.create({
        data: {
          id: run3Id,
          lectureId: lecture3Id,
          triggerType: "INITIAL_UPLOAD",
          status: "RUNNING",
          currentStage: "TRANSCRIBING",
          progressPercent: 45,
          workerId: "dead-worker-pid",
          leaseExpiresAt: new Date(Date.now() - 10_000),
          startedAt: new Date(Date.now() - 30_000),
          attemptCount: 1,
          createdByUserId: teacherId,
        },
      });

      const completedRun3 = await waitFor(async () => {
        const r = await db.prisma.processingRun.findUnique({ where: { id: run3Id } });
        return r?.status === "SUCCEEDED" ? r : null;
      });
      expect(completedRun3.currentStage).toBe("REVIEW_REQUIRED");
    } finally {
      await redisSub.unsubscribe(channel1).catch(() => {});
      await worker.queue.obliterate({ force: true }).catch(() => {});
      await worker.stop();
    }
  }, 35_000);

  it("emits PROCESSING_FAILED owner notification when final processing attempt fails", async () => {
    const config = parseAppConfig(process.env);
    const logger = pino({ level: "silent" });
    const lectureFailId = crypto.randomUUID();
    const runFailId = crypto.randomUUID();
    const outboxFailId = crypto.randomUUID();

    await db.prisma.lecture.create({
      data: {
        id: lectureFailId,
        title: "Unrecoverable Provider Failure Lecture",
        languageHint: "EN",
        courseId,
        semesterId,
        subjectId,
        ownerTeacherId: teacherId,
        processingStatus: "QUEUED",
        publicationStatus: "DRAFT",
      },
    });
    await db.prisma.processingRun.create({
      data: {
        id: runFailId,
        lectureId: lectureFailId,
        triggerType: "INITIAL_UPLOAD",
        status: "QUEUED",
        currentStage: "QUEUED",
        progressPercent: 0,
        createdByUserId: teacherId,
      },
    });
    await db.prisma.outboxEvent.create({
      data: {
        id: outboxFailId,
        eventType: OUTBOX_EVENT_PROCESSING_REQUESTED,
        aggregateType: "PROCESSING_RUN",
        aggregateId: runFailId,
        payload: {
          outboxEventId: outboxFailId,
          lectureId: lectureFailId,
          runId: runFailId,
          triggerType: "INITIAL_UPLOAD",
          requestedByUserId: teacherId,
        } satisfies Record<string, unknown> as Prisma.InputJsonValue,
        status: "PENDING",
      },
    });

    const failingProcessor: LecturePipelineProcessor = {
      async processRun() {
        throw new ProcessingStageError(
          "PERMANENT_PROVIDER_FAILURE",
          "Simulated permanent failure with Bearer sk-secret-should-be-redacted",
        );
      },
    };

    const failWorker = new SlateProcessingWorker(db.prisma, failingProcessor, logger, {
      redisUrl: config.redisUrl,
      queuePrefix: `${uniquePrefix}_fail`,
      concurrency: 1,
      maxAttempts: 1,
      outboxPollIntervalMs: 100,
    });

    try {
      await failWorker.start();
      const failedRun = await waitFor(async () => {
        const r = await db.prisma.processingRun.findUnique({ where: { id: runFailId } });
        return r?.status === "FAILED" ? r : null;
      }, 15_000);
      expect(failedRun.currentStage).toBe("FAILED");

      const failedNotif = await waitFor(async () =>
        db.prisma.notification.findFirst({
          where: { userId: teacherId, resourceId: lectureFailId, type: "PROCESSING_FAILED" },
        }),
      );
      expect(failedNotif.title).toContain("failed");
      expect(failedNotif.body).not.toContain("sk-secret-should-be-redacted");
    } finally {
      await failWorker.queue.obliterate({ force: true }).catch(() => {});
      await failWorker.stop();
    }
  }, 20_000);
});
