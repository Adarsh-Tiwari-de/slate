import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { parseAppConfig } from "@slate/config";
import { createDatabaseConnection, type DatabaseConnection } from "@slate/database";
import { LocalDiskStorageAdapter } from "@slate/storage";
import { config as loadDotenv } from "dotenv";
import { Redis } from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { FfprobeAudioInspector } from "../lib/audio-inspection.js";
import { hashPassword } from "../lib/crypto.js";
import { createLogger } from "../lib/logger.js";
import { PrismaAcademicsStore } from "../persistence/prisma-academics-store.js";
import { PrismaLecturesStore } from "../persistence/prisma-lectures-store.js";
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

const execFileAsync = promisify(execFile);

function firstCookie(header: string | string[] | undefined): string {
  if (Array.isArray(header)) return header[0] ?? "";
  return header ?? "";
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadDotenv({ path: path.resolve(__dirname, "../../../../.env") });

describe("API Milestone 3 PostgreSQL + LocalDiskStorage + FFprobe integration", () => {
  let db: DatabaseConnection | null = null;
  let redis: Redis | null = null;
  let storageDir: string;
  let fixturesDir: string;
  let storage: LocalDiskStorageAdapter;
  let app: ReturnType<typeof createApp>;
  let ffmpegPath: string;
  let ffprobePath: string;

  const testEmails = ["int3-admin@slate.local", "int3-teacher@slate.local"];
  const testCourseCode = "INT3-ML101";

  async function cleanup(connection: DatabaseConnection) {
    const course = await connection.prisma.course.findUnique({
      where: { code: testCourseCode },
    });
    if (course) {
      await connection.prisma.lecture.deleteMany({ where: { courseId: course.id } });
      await connection.prisma.uploadSession.deleteMany({ where: { courseId: course.id } });
      const semesters = await connection.prisma.semester.findMany({
        where: { courseId: course.id },
        select: { id: true },
      });
      const semIds = semesters.map((s) => s.id);
      if (semIds.length > 0) {
        const subjects = await connection.prisma.subject.findMany({
          where: { semesterId: { in: semIds } },
          select: { id: true },
        });
        const subjIds = subjects.map((s) => s.id);
        if (subjIds.length > 0) {
          await connection.prisma.teacherAssignment.deleteMany({
            where: { subjectId: { in: subjIds } },
          });
          await connection.prisma.subject.deleteMany({ where: { id: { in: subjIds } } });
        }
        await connection.prisma.semester.deleteMany({ where: { id: { in: semIds } } });
      }
      await connection.prisma.course.delete({ where: { id: course.id } });
    }
    await connection.prisma.user.deleteMany({ where: { email: { in: testEmails } } });
  }

  beforeAll(async () => {
    const config = parseAppConfig(process.env);
    ffmpegPath = config.ffmpegPath;
    ffprobePath = config.ffprobePath;

    storageDir = path.join(os.tmpdir(), `slate-int3-storage-${Date.now()}`);
    fixturesDir = path.join(os.tmpdir(), `slate-int3-fixtures-${Date.now()}`);
    await fs.mkdir(fixturesDir, { recursive: true });

    db = createDatabaseConnection(config.databaseUrl);
    redis = new Redis(config.redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 2000,
      retryStrategy: () => null,
    });

    storage = new LocalDiskStorageAdapter(storageDir);
    const auditService = new AuditService(new PrismaAuditStore(db.prisma));
    const academicsService = new AcademicsService(
      new PrismaAcademicsStore(db.prisma),
      auditService,
    );
    const lecturesService = new LecturesService(
      new PrismaLecturesStore(db.prisma),
      storage,
      new FfprobeAudioInspector(ffprobePath),
      auditService,
      {
        maxAudioUploadBytes: config.maxAudioUploadBytes,
        maxAudioDurationSeconds: config.maxAudioDurationSeconds,
        studentAudioPlaybackEnabled: config.studentAudioPlaybackEnabled,
      },
    );
    const authService = new AuthService(new PrismaAuthStore(db.prisma), auditService, {
      sessionSecret: config.sessionSecret,
      sessionIdleTtlMinutes: config.sessionIdleTtlMinutes,
      sessionAbsoluteTtlHours: config.sessionAbsoluteTtlHours,
    });

    app = createApp({
      config,
      logger: createLogger("silent"),
      authService,
      auditService,
      healthService: new HealthService(new PostgresRedisHealthProbe(db.prisma, redis)),
      academicsService,
      lecturesService,
      enableRequestLogging: false,
    });

    await cleanup(db);
    const pwHash = await hashPassword("Int3Password-2026!");
    const teacher = await db.prisma.user.create({
      data: {
        email: "int3-teacher@slate.local",
        displayName: "Int3 Teacher",
        passwordHash: pwHash,
        role: "TEACHER",
        status: "ACTIVE",
        mustChangePassword: false,
      },
    });
    const course = await db.prisma.course.create({
      data: { code: testCourseCode, title: "Applied Machine Learning" },
    });
    const semester = await db.prisma.semester.create({
      data: { courseId: course.id, code: "2026-FALL", name: "Fall 2026", isActive: true },
    });
    const subject = await db.prisma.subject.create({
      data: { semesterId: semester.id, code: "NN101", title: "Neural Networks" },
    });
    await db.prisma.teacherAssignment.create({
      data: { teacherId: teacher.id, subjectId: subject.id },
    });
  });

  afterAll(async () => {
    if (db) {
      await cleanup(db).catch(() => {});
      await db.disconnect();
    }
    if (redis) {
      redis.disconnect();
    }
    await fs.rm(storageDir, { recursive: true, force: true }).catch(() => {});
    await fs.rm(fixturesDir, { recursive: true, force: true }).catch(() => {});
  });

  it("validates real FFmpeg WAV audio, persists private asset + Postgres rows, and rejects video-in-webm + spoofed files", async () => {
    const validWavPath = path.join(fixturesDir, "valid-2s.wav");
    await execFileAsync(ffmpegPath, [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=2",
      "-ar",
      "16000",
      "-ac",
      "1",
      validWavPath,
    ]);
    const wavBytes = await fs.readFile(validWavPath);

    const videoWebmPath = path.join(fixturesDir, "video-track.webm");
    await execFileAsync(ffmpegPath, [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "color=c=black:s=64x64:d=1",
      "-f",
      "lavfi",
      "-i",
      "anullsrc=r=16000:cl=mono",
      "-t",
      "1",
      "-c:v",
      "libvpx",
      "-c:a",
      "libopus",
      videoWebmPath,
    ]);
    const videoWebmBytes = await fs.readFile(videoWebmPath);

    const loginRes = await request(app).post("/api/v1/auth/login").send({
      email: "int3-teacher@slate.local",
      password: "Int3Password-2026!",
    });
    const cookie = firstCookie(loginRes.headers["set-cookie"]);
    const csrf = loginRes.body.data.csrfToken as string;

    const mySubjects = await request(app)
      .get("/api/v1/academics/my-subjects")
      .set("Cookie", cookie);
    const subjectId = mySubjects.body.data.items[0].subjectId as string;

    // 1. Valid 2-second WAV audio upload -> Postgres Lecture + LectureAsset
    const initRes = await request(app)
      .post("/api/v1/lectures/uploads")
      .set("Cookie", cookie)
      .set("X-CSRF-Token", csrf)
      .send({
        subjectId,
        title: "Backpropagation in Hinglish",
        languageHint: "HINGLISH",
        filename: "hinglish-lecture.wav",
        mimeType: "audio/wav",
        sizeBytes: wavBytes.byteLength,
      });
    expect(initRes.status).toBe(201);

    const putRes = await request(app)
      .put(initRes.body.data.uploadPath as string)
      .set("Cookie", cookie)
      .set("X-CSRF-Token", csrf)
      .set("Content-Type", "audio/wav")
      .send(wavBytes);
    expect(putRes.status).toBe(200);

    const completeRes = await request(app)
      .post(initRes.body.data.completePath as string)
      .set("Cookie", cookie)
      .set("X-CSRF-Token", csrf)
      .send({});
    expect(completeRes.status).toBe(201);
    expect(completeRes.body.data.durationMs).toBeGreaterThanOrEqual(1900);
    expect(completeRes.body.data.durationMs).toBeLessThanOrEqual(2100);

    const detailRes = await request(app)
      .get(`/api/v1/lectures/${completeRes.body.data.id as string}`)
      .set("Cookie", cookie);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.assets).toHaveLength(1);
    expect(detailRes.body.data.assets[0].kind).toBe("ORIGINAL_AUDIO");

    // 2. Spoofed PNG claiming audio/wav -> rejected with 415 and removed from disk
    const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const spoofInit = await request(app)
      .post("/api/v1/lectures/uploads")
      .set("Cookie", cookie)
      .set("X-CSRF-Token", csrf)
      .send({
        subjectId,
        title: "Spoofed PNG",
        languageHint: "EN",
        filename: "not-audio.wav",
        mimeType: "audio/wav",
        sizeBytes: fakePng.byteLength,
      });
    await request(app)
      .put(spoofInit.body.data.uploadPath as string)
      .set("Cookie", cookie)
      .set("X-CSRF-Token", csrf)
      .set("Content-Type", "audio/wav")
      .send(fakePng);
    const spoofComplete = await request(app)
      .post(spoofInit.body.data.completePath as string)
      .set("Cookie", cookie)
      .set("X-CSRF-Token", csrf)
      .send({});
    expect(spoofComplete.status).toBe(415);

    const spoofUploadRow = await db!.prisma.uploadSession.findUnique({
      where: { id: spoofInit.body.data.uploadId as string },
    });
    expect(spoofUploadRow?.status).toBe("CANCELLED");
    expect(await storage.headObject(spoofUploadRow!.storageKey)).toBeNull();

    // 3. WebM containing video stream claiming audio/webm -> rejected with 415 and removed from disk
    const videoWebmInit = await request(app)
      .post("/api/v1/lectures/uploads")
      .set("Cookie", cookie)
      .set("X-CSRF-Token", csrf)
      .send({
        subjectId,
        title: "Sneaky Video WebM",
        languageHint: "EN",
        filename: "video-disguised.webm",
        mimeType: "audio/webm",
        sizeBytes: videoWebmBytes.byteLength,
      });
    await request(app)
      .put(videoWebmInit.body.data.uploadPath as string)
      .set("Cookie", cookie)
      .set("X-CSRF-Token", csrf)
      .set("Content-Type", "audio/webm")
      .send(videoWebmBytes);
    const videoWebmComplete = await request(app)
      .post(videoWebmInit.body.data.completePath as string)
      .set("Cookie", cookie)
      .set("X-CSRF-Token", csrf)
      .send({});
    expect(videoWebmComplete.status).toBe(415);
    expect(videoWebmComplete.body.error.message).toMatch(/audio-only/i);

    const videoUploadRow = await db!.prisma.uploadSession.findUnique({
      where: { id: videoWebmInit.body.data.uploadId as string },
    });
    expect(await storage.headObject(videoUploadRow!.storageKey)).toBeNull();

    // 4. Direct FFprobe duration limit guard (e.g. maxDurationSeconds: 1 on 2s file -> 422)
    const strictInspector = new FfprobeAudioInspector(ffprobePath);
    await expect(
      strictInspector.inspectFile({
        filePath: validWavPath,
        declaredMime: "audio/wav",
        maxDurationSeconds: 1,
      }),
    ).rejects.toMatchObject({ statusCode: 422, code: "UNPROCESSABLE_ENTITY" });
  });
});
