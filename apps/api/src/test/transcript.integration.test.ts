import path from "node:path";
import { parseAppConfig } from "@slate/config";
import type { TranscriptDetailDto } from "@slate/contracts";
import { createDatabaseConnection, type DatabaseConnection } from "@slate/database";
import { LocalDiskStorageAdapter } from "@slate/storage";
import { config as loadDotenv } from "dotenv";
import type { Express } from "express";
import fs from "node:fs/promises";
import os from "node:os";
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
import { PrismaTranscriptStore } from "../persistence/prisma-transcript-store.js";
import { AcademicsService } from "../services/academics-service.js";
import { AuditService } from "../services/audit-service.js";
import { AuthService } from "../services/auth-service.js";
import { HealthService } from "../services/health-service.js";
import { LecturesService } from "../services/lectures-service.js";
import { TranscriptService } from "../services/transcript-service.js";
import { Redis } from "ioredis";

loadDotenv({ path: path.resolve(import.meta.dirname, "../../../../.env") });

function firstCookie(header: string[] | string | undefined): string {
  const arr = Array.isArray(header) ? header : header ? [header] : [];
  return arr[0]?.split(";")[0] ?? "";
}

describe("API Milestone 6 PostgreSQL transcript versions, speaker mapping & concurrency conflict integration", () => {
  let db: DatabaseConnection | null = null;
  let redisHealth: Redis | null = null;
  let storageDir = "";
  let app: Express;

  const testCourseCode = `M6INT-${Date.now()}`;
  const emails = [
    "int6-teacher@slate.local",
    "int6-other-teacher@slate.local",
    "int6-student@slate.local",
  ];

  let lectureId = "";
  let v1Id = "";
  let v1Speaker2Id = "";
  let v1Segment2Id = "";
  let teacherCookie = "";
  let teacherCsrf = "";
  let otherTeacherCookie = "";
  let studentCookie = "";

  async function cleanup(conn: DatabaseConnection) {
    await conn.prisma.lecture.deleteMany({ where: { course: { code: testCourseCode } } });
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
    storageDir = path.join(os.tmpdir(), `slate-int6-storage-${Date.now()}`);
    await fs.mkdir(storageDir, { recursive: true });

    db = createDatabaseConnection(config.databaseUrl);
    redisHealth = new Redis(config.redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 2000,
      retryStrategy: () => null,
    });

    const logger = createLogger("silent");
    const storage = new LocalDiskStorageAdapter(storageDir);
    const auditService = new AuditService(new PrismaAuditStore(db.prisma));
    const academicsService = new AcademicsService(
      new PrismaAcademicsStore(db.prisma),
      auditService,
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
    );
    const transcriptService = new TranscriptService(
      new PrismaTranscriptStore(db.prisma),
      auditService,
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
      transcriptService,
      enableRequestLogging: false,
    });

    await cleanup(db);
    const pwHash = await hashPassword("Int6Password-2026!");
    const teacher = await db.prisma.user.create({
      data: {
        email: emails[0]!,
        displayName: "Dr. Sunita",
        passwordHash: pwHash,
        role: "TEACHER",
        status: "ACTIVE",
        mustChangePassword: false,
      },
    });
    const otherTeacher = await db.prisma.user.create({
      data: {
        email: emails[1]!,
        displayName: "Dr. Other",
        passwordHash: pwHash,
        role: "TEACHER",
        status: "ACTIVE",
        mustChangePassword: false,
      },
    });
    const student = await db.prisma.user.create({
      data: {
        email: emails[2]!,
        displayName: "Kiran Student",
        passwordHash: pwHash,
        role: "STUDENT",
        status: "ACTIVE",
        mustChangePassword: false,
      },
    });

    const course = await db.prisma.course.create({
      data: { code: testCourseCode, title: "Operating Systems" },
    });
    const semester = await db.prisma.semester.create({
      data: { courseId: course.id, code: "2026-AUT", name: "Autumn 2026", isActive: true },
    });
    const subjectA = await db.prisma.subject.create({
      data: { semesterId: semester.id, code: "OS-101", title: "Kernels" },
    });
    const subjectB = await db.prisma.subject.create({
      data: { semesterId: semester.id, code: "OS-102", title: "Compilers" },
    });
    await db.prisma.teacherAssignment.createMany({
      data: [
        { teacherId: teacher.id, subjectId: subjectA.id },
        { teacherId: otherTeacher.id, subjectId: subjectB.id },
      ],
    });
    await db.prisma.studentEnrollment.create({
      data: {
        studentId: student.id,
        semesterId: semester.id,
        subjectId: subjectA.id,
        status: "ACTIVE",
      },
    });

    const lecture = await db.prisma.lecture.create({
      data: {
        courseId: course.id,
        semesterId: semester.id,
        subjectId: subjectA.id,
        ownerTeacherId: teacher.id,
        title: "Virtual Memory & Page Tables",
        languageHint: "HINGLISH",
        processingStatus: "REVIEW_REQUIRED",
        publicationStatus: "DRAFT",
      },
    });
    lectureId = lecture.id;

    const v1 = await db.prisma.transcriptVersion.create({
      data: {
        lectureId,
        versionNumber: 1,
        source: "MACHINE",
        status: "CURRENT",
        languageDetected: ["hi", "en"],
        languageMode: "HINGLISH",
        providerId: "mock-stt",
        modelId: "mock-model",
      },
    });
    v1Id = v1.id;

    const sp1 = await db.prisma.transcriptSpeaker.create({
      data: {
        transcriptVersionId: v1Id,
        providerLabel: "SPEAKER_00",
        displayLabel: "Dr. Sunita",
        speakerKind: "TEACHER",
        isPrimaryTeacher: true,
      },
    });
    const sp2 = await db.prisma.transcriptSpeaker.create({
      data: {
        transcriptVersionId: v1Id,
        providerLabel: "SPEAKER_01",
        displayLabel: "Speaker 2",
        speakerKind: "UNKNOWN",
        isPrimaryTeacher: false,
      },
    });
    v1Speaker2Id = sp2.id;

    const seg1 = await db.prisma.transcriptSegment.create({
      data: {
        transcriptVersionId: v1Id,
        sequenceNumber: 0,
        startMs: 0,
        endMs: 3500,
        text: "आज हम virtual memory और page tables समझेंगे।",
        languageCode: "hi-en",
        speakerId: sp1.id,
        confidence: 0.92,
      },
    });
    const seg2 = await db.prisma.transcriptSegment.create({
      data: {
        transcriptVersionId: v1Id,
        sequenceNumber: 1,
        startMs: 3600,
        endMs: 6800,
        text: "Ma'am TLB miss penalty kitni hoti hai?",
        languageCode: "hi-en",
        speakerId: sp2.id,
        confidence: 0.86,
      },
    });
    v1Segment2Id = seg2.id;
    expect(seg1.id).toBeTruthy();

    await db.prisma.lecture.update({
      where: { id: lectureId },
      data: { activeTranscriptVersionId: v1Id },
    });

    const loginTeacher = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: emails[0], password: "Int6Password-2026!" });
    expect(loginTeacher.status).toBe(200);
    teacherCookie = firstCookie(loginTeacher.headers["set-cookie"]);
    teacherCsrf = loginTeacher.body.data.csrfToken as string;

    const loginOther = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: emails[1], password: "Int6Password-2026!" });
    expect(loginOther.status).toBe(200);
    otherTeacherCookie = firstCookie(loginOther.headers["set-cookie"]);

    const loginStudent = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: emails[2], password: "Int6Password-2026!" });
    expect(loginStudent.status).toBe(200);
    studentCookie = firstCookie(loginStudent.headers["set-cookie"]);
  });

  afterAll(async () => {
    if (db) {
      await cleanup(db).catch(() => {});
      await db.disconnect().catch(() => {});
    }
    if (redisHealth) {
      await redisHealth.quit().catch(() => {});
    }
    if (storageDir) {
      await fs.rm(storageDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  it("persists immutable transcript versions in PostgreSQL, enforces 409 VERSION_CONFLICT under parallel/stale writes, and checks RBAC", async () => {
    // Student cannot read DRAFT transcript; unassigned teacher gets 403
    expect(
      (
        await request(app)
          .get(`/api/v1/lectures/${lectureId}/transcript`)
          .set("Cookie", studentCookie)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/lectures/${lectureId}/transcript`)
          .set("Cookie", otherTeacherCookie)
      ).status,
    ).toBe(403);

    // Rename Speaker 2 -> creates v2
    const spRes = await request(app)
      .patch(`/api/v1/lectures/${lectureId}/transcript/speakers/${v1Speaker2Id}`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .send({
        ifMatchVersion: 1,
        displayLabel: "Student (Front Row)",
        speakerKind: "STUDENT",
      });
    expect(spRes.status).toBe(200);
    const v2 = spRes.body.data as TranscriptDetailDto;
    expect(v2.version.versionNumber).toBe(2);
    expect(v2.version.source).toBe("TEACHER_EDIT");
    expect(v2.version.status).toBe("CURRENT");

    // Stale edit targeting v1 segmentId/ifMatchVersion must fail 409 VERSION_CONFLICT
    const staleRes = await request(app)
      .patch(`/api/v1/lectures/${lectureId}/transcript/segments/${v1Segment2Id}`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .send({
        ifMatchVersion: 1,
        text: "Stale edit should fail",
      });
    expect(staleRes.status).toBe(409);
    expect(staleRes.body.error.code).toBe("VERSION_CONFLICT");

    // True concurrent write race against v2 -> exactly one succeeds (v3) and the other gets 409 VERSION_CONFLICT
    const [raceA, raceB] = await Promise.all([
      request(app)
        .post(`/api/v1/lectures/${lectureId}/transcript/versions`)
        .set("Cookie", teacherCookie)
        .set("X-CSRF-Token", teacherCsrf)
        .send({
          baseVersionId: v2.version.id,
          makeCurrent: true,
          segments: v2.segments.map((s, idx) =>
            idx === 1
              ? {
                  segmentId: s.id,
                  startMs: s.startMs,
                  endMs: s.endMs,
                  text: "Edit A: TLB miss penalty?",
                  speakerId: s.speakerId,
                }
              : {
                  segmentId: s.id,
                  startMs: s.startMs,
                  endMs: s.endMs,
                  text: s.text,
                  speakerId: s.speakerId,
                },
          ),
        }),
      request(app)
        .post(`/api/v1/lectures/${lectureId}/transcript/versions`)
        .set("Cookie", teacherCookie)
        .set("X-CSRF-Token", teacherCsrf)
        .send({
          baseVersionId: v2.version.id,
          makeCurrent: true,
          segments: v2.segments.map((s, idx) =>
            idx === 1
              ? {
                  segmentId: s.id,
                  startMs: s.startMs,
                  endMs: s.endMs,
                  text: "Edit B: TLB miss penalty?",
                  speakerId: s.speakerId,
                }
              : {
                  segmentId: s.id,
                  startMs: s.startMs,
                  endMs: s.endMs,
                  text: s.text,
                  speakerId: s.speakerId,
                },
          ),
        }),
    ]);

    const statuses = [raceA.status, raceB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);
    const winner = raceA.status === 201 ? raceA.body.data : raceB.body.data;
    expect(winner.version.versionNumber).toBe(3);

    // Check PostgreSQL state directly: v1 SUPERSEDED unmodified, v2 SUPERSEDED, exactly one v3 CURRENT
    const dbVersions = await db!.prisma.transcriptVersion.findMany({
      where: { lectureId },
      orderBy: { versionNumber: "asc" },
      include: { segments: { orderBy: { sequenceNumber: "asc" } } },
    });
    expect(dbVersions).toHaveLength(3);
    expect(dbVersions.map((v) => v.status)).toEqual(["SUPERSEDED", "SUPERSEDED", "CURRENT"]);
    expect(dbVersions[0]!.segments[1]!.isEdited).toBe(false);
    expect(dbVersions[2]!.segments[1]!.isEdited).toBe(true);

    const dbLecture = await db!.prisma.lecture.findUniqueOrThrow({ where: { id: lectureId } });
    expect(dbLecture.activeTranscriptVersionId).toBe(dbVersions[2]!.id);

    // Publish lecture -> student can now read v3 CURRENT transcript, but cannot query v1
    await db!.prisma.lecture.update({
      where: { id: lectureId },
      data: { processingStatus: "COMPLETED", publicationStatus: "PUBLISHED" },
    });
    const studentCurrent = await request(app)
      .get(`/api/v1/lectures/${lectureId}/transcript`)
      .set("Cookie", studentCookie);
    expect(studentCurrent.status).toBe(200);
    expect(studentCurrent.body.data.version.versionNumber).toBe(3);

    const studentOld = await request(app)
      .get(`/api/v1/lectures/${lectureId}/transcript?versionId=${v1Id}`)
      .set("Cookie", studentCookie);
    expect(studentOld.status).toBe(403);
  });
});
