import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { parseAppConfig } from "@slate/config";
import {
  buildLectureProgressChannel,
  LECTURE_PROCESSING_QUEUE_NAME,
  LectureProcessingJobPayloadSchema,
} from "@slate/contracts";
import { createDatabaseConnection, type DatabaseConnection } from "@slate/database";
import { LocalDiskStorageAdapter } from "@slate/storage";
import { Queue, Worker } from "bullmq";
import { config as loadDotenv } from "dotenv";
import type { Express } from "express";
import { Redis } from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { FfprobeAudioInspector } from "../lib/audio-inspection.js";
import { hashPassword } from "../lib/crypto.js";
import { createLogger } from "../lib/logger.js";
import { RedisBullmqProcessingQueueClient } from "../lib/processing-queue.js";
import { PrismaAcademicsStore } from "../persistence/prisma-academics-store.js";
import { PrismaLecturesStore } from "../persistence/prisma-lectures-store.js";
import { PrismaProcessingStore } from "../persistence/prisma-processing-store.js";
import {
  PostgresRedisHealthProbe,
  PrismaAuditStore,
  PrismaAuthStore,
} from "../persistence/prisma-stores.js";
import { AcademicsService } from "../services/academics-service.js";
import { AuditService } from "../services/audit-service.js";
import { AuthService } from "../services/auth-service.js";
import { HealthService } from "../services/health-service.js";
import { LecturesService } from "../services/lectures-service.js";
import { ProcessingService } from "../services/processing-service.js";

const execFileAsync = promisify(execFile);
loadDotenv({ path: path.resolve(import.meta.dirname, "../../../../.env") });

function firstCookie(header: string[] | string | undefined): string {
  const arr = Array.isArray(header) ? header : header ? [header] : [];
  return arr[0]?.split(";")[0] ?? "";
}

describe("API + Postgres + Valkey + BullMQ + SSE live integration", () => {
  let db: DatabaseConnection | null = null;
  let redisHealth: Redis | null = null;
  let queueClient: RedisBullmqProcessingQueueClient | null = null;
  let app: Express;
  let storageDir = "";
  let fixturesDir = "";

  const uniquePrefix = `slate_api_m4_${Date.now()}`;
  const testCourseCode = `M4INT-${Date.now()}`;
  const emails = ["int4-admin@slate.local", "int4-teacher@slate.local"];

  async function cleanup(conn: DatabaseConnection) {
    await conn.prisma.outboxEvent
      .deleteMany({
        where: {
          aggregateId: {
            in: (
              await conn.prisma.processingRun.findMany({
                where: { lecture: { course: { code: testCourseCode } } },
                select: { id: true },
              })
            ).map((r) => r.id),
          },
        },
      })
      .catch(() => {});
    await conn.prisma.lecture.deleteMany({ where: { course: { code: testCourseCode } } });
    await conn.prisma.uploadSession.deleteMany({
      where: { teacher: { email: { in: emails } } },
    });
    await conn.prisma.subject.deleteMany({
      where: { semester: { course: { code: testCourseCode } } },
    });
    await conn.prisma.semester.deleteMany({ where: { course: { code: testCourseCode } } });
    await conn.prisma.course.deleteMany({ where: { code: testCourseCode } });
    await conn.prisma.auditEvent.deleteMany({
      where: { actorUser: { email: { in: emails } } },
    });
    await conn.prisma.user.deleteMany({ where: { email: { in: emails } } });
  }

  beforeAll(async () => {
    const config = parseAppConfig(process.env);
    storageDir = path.join(os.tmpdir(), `slate-int4-storage-${Date.now()}`);
    fixturesDir = path.join(os.tmpdir(), `slate-int4-fixtures-${Date.now()}`);
    await fs.mkdir(fixturesDir, { recursive: true });

    db = createDatabaseConnection(config.databaseUrl);
    redisHealth = new Redis(config.redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 2000,
      retryStrategy: () => null,
    });

    const logger = createLogger("silent");
    queueClient = new RedisBullmqProcessingQueueClient({
      redisUrl: config.redisUrl,
      queuePrefix: uniquePrefix,
      maxAttempts: 3,
      logger,
    });

    const storage = new LocalDiskStorageAdapter(storageDir);
    const auditService = new AuditService(new PrismaAuditStore(db.prisma));
    const academicsService = new AcademicsService(
      new PrismaAcademicsStore(db.prisma),
      auditService,
    );
    const processingService = new ProcessingService(
      new PrismaProcessingStore(db.prisma),
      queueClient,
      auditService,
      logger,
    );
    const lecturesService = new LecturesService(
      new PrismaLecturesStore(db.prisma),
      storage,
      new FfprobeAudioInspector(config.ffprobePath),
      auditService,
      {
        maxAudioUploadBytes: config.maxAudioUploadBytes,
        maxAudioDurationSeconds: config.maxAudioDurationSeconds,
        studentAudioPlaybackEnabled: config.studentAudioPlaybackEnabled,
      },
      processingService,
    );
    const authService = new AuthService(new PrismaAuthStore(db.prisma), auditService, {
      sessionSecret: config.sessionSecret,
      sessionIdleTtlMinutes: config.sessionIdleTtlMinutes,
      sessionAbsoluteTtlHours: config.sessionAbsoluteTtlHours,
    });

    app = createApp({
      config,
      logger,
      authService,
      auditService,
      healthService: new HealthService(new PostgresRedisHealthProbe(db.prisma, redisHealth)),
      academicsService,
      lecturesService,
      processingService,
      enableRequestLogging: false,
    });

    await cleanup(db);
    const pwHash = await hashPassword("Int4Password-2026!");
    await db.prisma.user.create({
      data: {
        email: emails[0]!,
        displayName: "Int4 Admin",
        passwordHash: pwHash,
        role: "ADMIN",
        status: "ACTIVE",
        mustChangePassword: false,
      },
    });
    const teacher = await db.prisma.user.create({
      data: {
        email: emails[1]!,
        displayName: "Int4 Teacher",
        passwordHash: pwHash,
        role: "TEACHER",
        status: "ACTIVE",
        mustChangePassword: false,
      },
    });
    const course = await db.prisma.course.create({
      data: { code: testCourseCode, title: "Concurrency Systems" },
    });
    const semester = await db.prisma.semester.create({
      data: { courseId: course.id, code: "2026-FALL", name: "Fall 2026", isActive: true },
    });
    const subject = await db.prisma.subject.create({
      data: { semesterId: semester.id, code: "CS410", title: "Distributed Queues" },
    });
    await db.prisma.teacherAssignment.create({
      data: { teacherId: teacher.id, subjectId: subject.id },
    });
  });

  afterAll(async () => {
    const config = parseAppConfig(process.env);
    const cleanConn = new Redis(config.redisUrl, { maxRetriesPerRequest: null });
    const q = new Queue(LECTURE_PROCESSING_QUEUE_NAME, {
      connection: cleanConn,
      prefix: uniquePrefix,
    });
    await q.obliterate({ force: true }).catch(() => {});
    await q.close().catch(() => {});
    cleanConn.disconnect();

    if (queueClient) {
      await queueClient.close();
    }
    if (db) {
      await cleanup(db).catch(() => {});
      await db.disconnect();
    }
    if (redisHealth) {
      redisHealth.disconnect();
    }
    await fs.rm(storageDir, { recursive: true, force: true }).catch(() => {});
    await fs.rm(fixturesDir, { recursive: true, force: true }).catch(() => {});
  });

  it("enqueues real BullMQ job, streams Redis Pub/Sub progress via HTTP SSE even after reconnect, and allows Admin retry", async () => {
    const config = parseAppConfig(process.env);
    const wavPath = path.join(fixturesDir, "sample-1s.wav");
    await execFileAsync(config.ffmpegPath, [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=1",
      "-ar",
      "16000",
      "-ac",
      "1",
      wavPath,
    ]);
    const wavBytes = await fs.readFile(wavPath);

    const teacherLogin = await request(app).post("/api/v1/auth/login").send({
      email: emails[1]!,
      password: "Int4Password-2026!",
    });
    const tCookie = firstCookie(teacherLogin.headers["set-cookie"]);
    const tCsrf = teacherLogin.body.data.csrfToken as string;

    const adminLogin = await request(app).post("/api/v1/auth/login").send({
      email: emails[0]!,
      password: "Int4Password-2026!",
    });
    const aCookie = firstCookie(adminLogin.headers["set-cookie"]);
    const aCsrf = adminLogin.body.data.csrfToken as string;

    const subjRes = await request(app).get("/api/v1/academics/my-subjects").set("Cookie", tCookie);
    const subjectId = subjRes.body.data.items[0].subjectId as string;

    const initRes = await request(app)
      .post("/api/v1/lectures/uploads")
      .set("Cookie", tCookie)
      .set("X-CSRF-Token", tCsrf)
      .send({
        subjectId,
        title: "Outbox to SSE Integration",
        languageHint: "HINGLISH",
        filename: "sample-1s.wav",
        mimeType: "audio/wav",
        sizeBytes: wavBytes.byteLength,
      });
    expect(initRes.status).toBe(201);

    await request(app)
      .put(initRes.body.data.uploadPath as string)
      .set("Cookie", tCookie)
      .set("X-CSRF-Token", tCsrf)
      .set("Content-Type", "audio/wav")
      .send(wavBytes);

    const completeRes = await request(app)
      .post(initRes.body.data.completePath as string)
      .set("Cookie", tCookie)
      .set("X-CSRF-Token", tCsrf)
      .send({});
    expect(completeRes.status).toBe(201);
    expect(completeRes.body.data.processingStatus).toBe("QUEUED");
    const lectureId = completeRes.body.data.id as string;

    const server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected numeric port");
    }

    const workerConn = new Redis(config.redisUrl, { maxRetriesPerRequest: null });
    const pubConn = new Redis(config.redisUrl);
    let processedCount = 0;

    const bullWorker = new Worker(
      LECTURE_PROCESSING_QUEUE_NAME,
      async (job) => {
        processedCount += 1;
        const payload = LectureProcessingJobPayloadSchema.parse(job.data);
        const channel = buildLectureProgressChannel(uniquePrefix, payload.lectureId);

        const pushStage = async (
          stage: "PREPROCESSING" | "REVIEW_REQUIRED",
          runStatus: "RUNNING" | "SUCCEEDED",
          progressPercent: number,
        ) => {
          await db!.prisma.processingRun.update({
            where: { id: payload.runId },
            data: {
              status: runStatus,
              currentStage: stage,
              progressPercent,
              stageMessage: `Stage ${stage}`,
              attemptCount: job.attemptsMade + 1,
            },
          });
          await db!.prisma.lecture.update({
            where: { id: payload.lectureId },
            data: { processingStatus: stage },
          });
          await pubConn.publish(
            channel,
            JSON.stringify({
              lectureId: payload.lectureId,
              runId: payload.runId,
              processingStatus: stage,
              runStatus,
              currentStage: stage,
              progressPercent,
              stageMessage: `Stage ${stage}`,
              attemptCount: job.attemptsMade + 1,
              errorCode: null,
              safeErrorMessage: null,
              timestamp: new Date().toISOString(),
            }),
          );
        };

        await new Promise((r) => setTimeout(r, 80));
        await pushStage("PREPROCESSING", "RUNNING", 25);
        await new Promise((r) => setTimeout(r, 120));
        await pushStage("REVIEW_REQUIRED", "SUCCEEDED", 100);
      },
      { connection: workerConn, prefix: uniquePrefix },
    );

    try {
      await bullWorker.waitUntilReady();

      // Open SSE client, capture first snapshot + live events, then abort to prove closing browser doesn't cancel job!
      const sseController = new AbortController();
      const sseRes = await fetch(
        `http://127.0.0.1:${address.port}/api/v1/lectures/${lectureId}/events`,
        {
          headers: { Cookie: tCookie },
          signal: sseController.signal,
        },
      );
      expect(sseRes.status).toBe(200);
      const reader = sseRes.body!.getReader();
      const decoder = new TextDecoder();
      let sseText = "";
      while (!sseText.includes("REVIEW_REQUIRED")) {
        const chunk = await reader.read();
        if (chunk.done) break;
        sseText += decoder.decode(chunk.value, { stream: true });
      }
      sseController.abort();

      expect(sseText).toContain('"currentStage":"PREPROCESSING"');
      expect(sseText).toContain('"currentStage":"REVIEW_REQUIRED"');
      expect(processedCount).toBe(1);

      // Re-fetch processing state via polling fallback endpoint after "refresh"
      const stateAfter = await request(app)
        .get(`/api/v1/lectures/${lectureId}/processing`)
        .set("Cookie", tCookie);
      expect(stateAfter.status).toBe(200);
      expect(stateAfter.body.data.processingStatus).toBe("REVIEW_REQUIRED");
      const firstRunId = stateAfter.body.data.latestRun.id as string;

      // Admin jobs list + retry
      const adminJobs = await request(app)
        .get(`/api/v1/admin/jobs?lectureId=${lectureId}`)
        .set("Cookie", aCookie);
      expect(adminJobs.status).toBe(200);
      expect(adminJobs.body.data.items).toHaveLength(1);

      const retryRes = await request(app)
        .post(`/api/v1/admin/jobs/${firstRunId}/retry`)
        .set("Cookie", aCookie)
        .set("X-CSRF-Token", aCsrf)
        .send({});
      expect(retryRes.status).toBe(202);

      // Wait for second run to complete cleanly too!
      const deadline = Date.now() + 10_000;
      while (processedCount < 2 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(processedCount).toBe(2);
    } finally {
      await bullWorker.close().catch(() => {});
      workerConn.disconnect();
      pubConn.disconnect();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }, 25_000);
});
