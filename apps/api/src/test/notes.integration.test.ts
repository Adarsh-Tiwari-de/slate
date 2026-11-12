import path from "node:path";
import { parseAppConfig } from "@slate/config";
import type { NotesDetailDto } from "@slate/contracts";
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
import { PrismaNotesStore } from "../persistence/prisma-notes-store.js";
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
import { NotesService } from "../services/notes-service.js";
import { Redis } from "ioredis";

loadDotenv({ path: path.resolve(import.meta.dirname, "../../../../.env") });

function firstCookie(header: string[] | string | undefined): string {
  const arr = Array.isArray(header) ? header : header ? [header] : [];
  return arr[0]?.split(";")[0] ?? "";
}

describe("API Milestone 7 PostgreSQL notes versions, provenance & 409 conflict integration", () => {
  let db: DatabaseConnection | null = null;
  let redisHealth: Redis | null = null;
  let storageDir = "";
  let app: Express;

  const testCourseCode = `M7INT-${Date.now()}`;
  const emails = ["int7-teacher@slate.local", "int7-student@slate.local"];

  let lectureId = "";
  let transcriptV1Id = "";
  let notesV1Id = "";
  let segment1Id = "";
  let teacherCookie = "";
  let teacherCsrf = "";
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
    storageDir = path.join(os.tmpdir(), `slate-int7-storage-${Date.now()}`);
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
    const notesService = new NotesService(new PrismaNotesStore(db.prisma), auditService);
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
      notesService,
      enableRequestLogging: false,
    });

    await cleanup(db);
    const pwHash = await hashPassword("Int7Password-2026!");
    const teacher = await db.prisma.user.create({
      data: {
        email: emails[0]!,
        displayName: "Dr. Meera",
        passwordHash: pwHash,
        role: "TEACHER",
        status: "ACTIVE",
        mustChangePassword: false,
      },
    });
    const student = await db.prisma.user.create({
      data: {
        email: emails[1]!,
        displayName: "Riya Student",
        passwordHash: pwHash,
        role: "STUDENT",
        status: "ACTIVE",
        mustChangePassword: false,
      },
    });
    const course = await db.prisma.course.create({
      data: { code: testCourseCode, title: "Algorithms" },
    });
    const semester = await db.prisma.semester.create({
      data: { courseId: course.id, code: "2026-AUT", name: "Autumn 2026", isActive: true },
    });
    const subject = await db.prisma.subject.create({
      data: { semesterId: semester.id, code: "ALG-201", title: "Graphs" },
    });
    await db.prisma.teacherAssignment.create({
      data: { teacherId: teacher.id, subjectId: subject.id },
    });
    await db.prisma.studentEnrollment.create({
      data: {
        studentId: student.id,
        semesterId: semester.id,
        subjectId: subject.id,
        status: "ACTIVE",
      },
    });

    const lecture = await db.prisma.lecture.create({
      data: {
        courseId: course.id,
        semesterId: semester.id,
        subjectId: subject.id,
        ownerTeacherId: teacher.id,
        title: "Shortest Paths",
        languageHint: "HINGLISH",
        processingStatus: "REVIEW_REQUIRED",
        publicationStatus: "DRAFT",
      },
    });
    lectureId = lecture.id;

    const tv1 = await db.prisma.transcriptVersion.create({
      data: {
        lectureId,
        versionNumber: 1,
        source: "MACHINE",
        status: "CURRENT",
        languageDetected: ["hi", "en"],
        languageMode: "HINGLISH",
      },
    });
    transcriptV1Id = tv1.id;

    const seg1 = await db.prisma.transcriptSegment.create({
      data: {
        transcriptVersionId: transcriptV1Id,
        sequenceNumber: 0,
        startMs: 0,
        endMs: 3200,
        text: "Dijkstra algorithm non-negative weights ke liye shortest path deta hai.",
      },
    });
    segment1Id = seg1.id;

    const nv1 = await db.prisma.notesVersion.create({
      data: {
        lectureId,
        transcriptVersionId: transcriptV1Id,
        versionNumber: 1,
        source: "MACHINE",
        status: "CURRENT",
        languageMode: "HINGLISH",
        contentJson: {
          schemaVersion: 1,
          title: "Shortest Paths",
          overview: "Dijkstra overview.",
          learningObjectives: ["Trace Dijkstra"],
          sections: [
            {
              heading: "Dijkstra's Algorithm",
              summary: "Greedy relaxation with a min-heap.",
              keyPoints: ["Requires non-negative edge weights"],
              definitions: [],
              examples: [],
              sourceSegmentIds: [segment1Id],
            },
          ],
          importantTerms: [],
          recap: ["Use priority queue"],
          questionsForRevision: ["Why do negative edges break Dijkstra?"],
        },
        renderedMarkdown: "# Shortest Paths\n\n## Overview\nDijkstra overview.",
        providerId: "mock-notes",
        modelId: "mock-grounded-notes-v1",
      },
    });
    notesV1Id = nv1.id;

    await db.prisma.lecture.update({
      where: { id: lectureId },
      data: { activeTranscriptVersionId: transcriptV1Id, activeNotesVersionId: notesV1Id },
    });

    const loginTeacher = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: emails[0], password: "Int7Password-2026!" });
    teacherCookie = firstCookie(loginTeacher.headers["set-cookie"]);
    teacherCsrf = loginTeacher.body.data.csrfToken as string;

    const loginStudent = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: emails[1], password: "Int7Password-2026!" });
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

  it("persists immutable notes versions in PostgreSQL, enforces transcript provenance & parallel 409 VERSION_CONFLICT", async () => {
    expect(
      (await request(app).get(`/api/v1/lectures/${lectureId}/notes`).set("Cookie", studentCookie))
        .status,
    ).toBe(403);

    const getV1 = await request(app)
      .get(`/api/v1/lectures/${lectureId}/notes`)
      .set("Cookie", teacherCookie);
    expect(getV1.status).toBe(200);
    const v1Detail = getV1.body.data as NotesDetailDto;
    expect(v1Detail.version.transcriptVersionNumber).toBe(1);

    // Parallel save race against v1 -> 201 wins v2, loser gets 409 VERSION_CONFLICT
    const [raceA, raceB] = await Promise.all([
      request(app)
        .post(`/api/v1/lectures/${lectureId}/notes/versions`)
        .set("Cookie", teacherCookie)
        .set("X-CSRF-Token", teacherCsrf)
        .send({
          baseVersionId: notesV1Id,
          makeCurrent: true,
          content: { ...v1Detail.content, overview: "Updated by Edit A" },
        }),
      request(app)
        .post(`/api/v1/lectures/${lectureId}/notes/versions`)
        .set("Cookie", teacherCookie)
        .set("X-CSRF-Token", teacherCsrf)
        .send({
          baseVersionId: notesV1Id,
          makeCurrent: true,
          content: { ...v1Detail.content, overview: "Updated by Edit B" },
        }),
    ]);

    expect([raceA.status, raceB.status].sort((a, b) => a - b)).toEqual([201, 409]);

    const rows = await db!.prisma.notesVersion.findMany({
      where: { lectureId },
      orderBy: { versionNumber: "asc" },
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]!.status).toBe("SUPERSEDED");
    expect(rows[1]!.status).toBe("CURRENT");
    expect(rows[1]!.transcriptVersionId).toBe(transcriptV1Id);
  });
});
