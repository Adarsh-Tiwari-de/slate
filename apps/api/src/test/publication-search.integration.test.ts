import path from "node:path";
import { parseAppConfig } from "@slate/config";
import { renderStructuredNotesToMarkdown, type StructuredNotesContent } from "@slate/contracts";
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
import { PrismaTranscriptStore } from "../persistence/prisma-transcript-store.js";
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
import { TranscriptService } from "../services/transcript-service.js";
import { Redis } from "ioredis";

loadDotenv({ path: path.resolve(import.meta.dirname, "../../../../.env") });

function firstCookie(header: string[] | string | undefined): string {
  const arr = Array.isArray(header) ? header : header ? [header] : [];
  return arr[0]?.split(";")[0] ?? "";
}

describe("API Milestone 8 PostgreSQL scoped search, publication & unpublish integration", () => {
  let db: DatabaseConnection | null = null;
  let redisHealth: Redis | null = null;
  let storageDir = "";
  let app: Express;

  const testCourseCode = `M8INT-${Date.now()}`;
  const emails = [
    "int8-teacher@slate.local",
    "int8-student-a@slate.local",
    "int8-student-b@slate.local",
  ];

  let subjectAId = "";
  let subjectBId = "";
  let publishedLectureId = "";
  let draftLectureId = "";
  let otherSubjectPublishedLectureId = "";
  let teacherCookie = "";
  let teacherCsrf = "";
  let studentACookie = "";
  let studentBCookie = "";

  async function cleanup(conn: DatabaseConnection) {
    await conn.prisma.lecture.deleteMany({ where: { course: { code: testCourseCode } } });
    await conn.prisma.subject.deleteMany({
      where: { semester: { course: { code: testCourseCode } } },
    });
    await conn.prisma.semester.deleteMany({ where: { course: { code: testCourseCode } } });
    await conn.prisma.course.deleteMany({ where: { code: testCourseCode } });
    await conn.prisma.user.deleteMany({ where: { email: { in: emails } } });
  }

  beforeAll(async () => {
    const config = parseAppConfig(process.env);
    db = createDatabaseConnection(config.databaseUrl);
    redisHealth = new Redis(config.redisUrl);
    await cleanup(db);

    storageDir = path.join(os.tmpdir(), `slate-m8-int-${Date.now()}`);
    const storage = new LocalDiskStorageAdapter(storageDir);
    const auditStore = new PrismaAuditStore(db.prisma);
    const auditService = new AuditService(auditStore);

    const passwordHash = await hashPassword("SlatePass123!");
    const teacher = await db.prisma.user.create({
      data: {
        email: emails[0]!,
        displayName: "M8 Teacher",
        role: "TEACHER",
        passwordHash,
        mustChangePassword: false,
      },
    });
    const studentA = await db.prisma.user.create({
      data: {
        email: emails[1]!,
        displayName: "Student A",
        role: "STUDENT",
        passwordHash,
        mustChangePassword: false,
      },
    });
    const studentB = await db.prisma.user.create({
      data: {
        email: emails[2]!,
        displayName: "Student B",
        role: "STUDENT",
        passwordHash,
        mustChangePassword: false,
      },
    });

    const course = await db.prisma.course.create({
      data: { code: testCourseCode, title: "Computer Networks" },
    });
    const semester = await db.prisma.semester.create({
      data: { courseId: course.id, code: "S1", name: "Semester 1" },
    });
    const subjA = await db.prisma.subject.create({
      data: { semesterId: semester.id, code: "CN-101", title: "Routing Protocols" },
    });
    const subjB = await db.prisma.subject.create({
      data: { semesterId: semester.id, code: "CN-201", title: "Wireless MAC" },
    });
    subjectAId = subjA.id;
    subjectBId = subjB.id;

    await db.prisma.teacherAssignment.createMany({
      data: [
        { teacherId: teacher.id, subjectId: subjectAId },
        { teacherId: teacher.id, subjectId: subjectBId },
      ],
    });
    await db.prisma.studentEnrollment.createMany({
      data: [
        {
          studentId: studentA.id,
          semesterId: semester.id,
          subjectId: subjectAId,
          status: "ACTIVE",
        },
        {
          studentId: studentB.id,
          semesterId: semester.id,
          subjectId: subjectBId,
          status: "ACTIVE",
        },
      ],
    });

    const lectureA = await db.prisma.lecture.create({
      data: {
        title: "BGP Path Selection",
        description: "Inter-domain AS routing.",
        languageHint: "HINGLISH",
        courseId: course.id,
        semesterId: semester.id,
        subjectId: subjectAId,
        ownerTeacherId: teacher.id,
        processingStatus: "REVIEW_REQUIRED",
        publicationStatus: "DRAFT",
      },
    });
    publishedLectureId = lectureA.id;

    const audioKey = `lectures/${lectureA.id}/audio.wav`;
    await storage.putBuffer(audioKey, Buffer.from("0123456789abcdefghijklmnopqrstuvwxyz"));
    await db.prisma.lectureAsset.create({
      data: {
        lectureId: lectureA.id,
        kind: "ORIGINAL_AUDIO",
        storageKey: audioKey,
        mimeType: "audio/wav",
        originalFilename: "bgp.wav",
        sizeBytes: 36,
        sha256: "abc",
      },
    });

    const tvA = await db.prisma.transcriptVersion.create({
      data: {
        lectureId: lectureA.id,
        versionNumber: 1,
        source: "MACHINE",
        status: "CURRENT",
        languageMode: "HINGLISH",
        languageDetected: ["hi", "en"],
      },
    });
    await db.prisma.transcriptSegment.create({
      data: {
        transcriptVersionId: tvA.id,
        sequenceNumber: 0,
        startMs: 0,
        endMs: 5000,
        text: "Yahan autonomous system BGP path और स्थानीय preference dekha jata hai.",
        languageCode: "hi-en",
      },
    });
    await db.prisma.lecture.update({
      where: { id: lectureA.id },
      data: { activeTranscriptVersionId: tvA.id },
    });

    const notesContentA: StructuredNotesContent = {
      schemaVersion: 1,
      title: "BGP Study Sheet",
      overview: "Explains AS_PATH and local preference attributes.",
      learningObjectives: ["Trace BGP tie-breakers"],
      sections: [
        {
          heading: "Route Selection",
          summary: "Longest prefix match and local preference come first.",
          keyPoints: ["Avoid routing loops with AS_PATH."],
          definitions: [{ term: "MED", definition: "Multi-Exit Discriminator metric." }],
          examples: ["Multi-homed enterprise prefers primary ISP."],
          sourceSegmentIds: [],
        },
      ],
      importantTerms: [{ term: "EBGP", explanation: "External BGP peering." }],
      recap: ["Verify route advertisements carefully."],
      questionsForRevision: ["How does MED differ from Local Preference?"],
    };
    const nvA = await db.prisma.notesVersion.create({
      data: {
        lectureId: lectureA.id,
        transcriptVersionId: tvA.id,
        versionNumber: 1,
        source: "MACHINE",
        status: "CURRENT",
        languageMode: "HINGLISH",
        contentJson: notesContentA as object,
        renderedMarkdown: renderStructuredNotesToMarkdown(notesContentA),
      },
    });
    // Also create a DRAFT notes version containing an unreleased keyword that must NEVER match
    await db.prisma.notesVersion.create({
      data: {
        lectureId: lectureA.id,
        transcriptVersionId: tvA.id,
        versionNumber: 2,
        source: "REPROCESS",
        status: "DRAFT",
        languageMode: "ENGLISH",
        contentJson: notesContentA as object,
        renderedMarkdown: "# HiddenUnpublishedKeyword999\nSecret draft note.",
      },
    });
    await db.prisma.lecture.update({
      where: { id: lectureA.id },
      data: { activeNotesVersionId: nvA.id },
    });

    // Private DRAFT lecture in subject A with unique secret phrase (must NEVER match for Student A)
    const draftA = await db.prisma.lecture.create({
      data: {
        title: "ConfidentialDraftSecret777",
        description: "Unreviewed lecture.",
        languageHint: "EN",
        courseId: course.id,
        semesterId: semester.id,
        subjectId: subjectAId,
        ownerTeacherId: teacher.id,
        processingStatus: "REVIEW_REQUIRED",
        publicationStatus: "DRAFT",
      },
    });
    draftLectureId = draftA.id;
    const tvDraft = await db.prisma.transcriptVersion.create({
      data: {
        lectureId: draftA.id,
        versionNumber: 1,
        source: "MACHINE",
        status: "CURRENT",
        languageMode: "ENGLISH",
        languageDetected: ["en"],
      },
    });
    await db.prisma.transcriptSegment.create({
      data: {
        transcriptVersionId: tvDraft.id,
        sequenceNumber: 0,
        startMs: 0,
        endMs: 2000,
        text: "LeakedDraftSegmentToken444 inside unpublished lecture.",
      },
    });

    // Published lecture in Subject B (Student A not enrolled; Student B enrolled)
    const pubB = await db.prisma.lecture.create({
      data: {
        title: "CSMA CA Hidden Terminal",
        description: "802.11 RTS/CTS",
        languageHint: "EN",
        courseId: course.id,
        semesterId: semester.id,
        subjectId: subjectBId,
        ownerTeacherId: teacher.id,
        processingStatus: "COMPLETED",
        publicationStatus: "PUBLISHED",
        publishedAt: new Date(),
        publishedById: teacher.id,
      },
    });
    otherSubjectPublishedLectureId = pubB.id;

    app = createApp({
      config,
      logger: createLogger("silent"),
      authService: new AuthService(new PrismaAuthStore(db.prisma), auditService, {
        sessionSecret: config.sessionSecret,
        sessionIdleTtlMinutes: 480,
        sessionAbsoluteTtlHours: 24,
      }),
      healthService: new HealthService(new PostgresRedisHealthProbe(db.prisma, redisHealth)),
      auditService,
      academicsService: new AcademicsService(new PrismaAcademicsStore(db.prisma), auditService),
      lecturesService: new LecturesService(
        new PrismaLecturesStore(db.prisma),
        storage,
        new FfprobeAudioInspector(config.ffprobePath),
        auditService,
        {
          maxAudioUploadBytes: config.maxAudioUploadBytes,
          maxAudioDurationSeconds: config.maxAudioDurationSeconds,
          studentAudioPlaybackEnabled: true,
        },
      ),
      transcriptService: new TranscriptService(new PrismaTranscriptStore(db.prisma), auditService),
      notesService: new NotesService(new PrismaNotesStore(db.prisma), auditService),
    });

    const tLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: emails[0], password: "SlatePass123!" });
    teacherCookie = firstCookie(tLogin.headers["set-cookie"]);
    teacherCsrf = tLogin.body.data.csrfToken as string;

    const aLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: emails[1], password: "SlatePass123!" });
    studentACookie = firstCookie(aLogin.headers["set-cookie"]);

    const bLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: emails[2], password: "SlatePass123!" });
    studentBCookie = firstCookie(bLogin.headers["set-cookie"]);
  });

  afterAll(async () => {
    if (db) {
      await cleanup(db);
      await db.disconnect();
    }
    if (redisHealth) {
      await redisHealth.quit();
    }
    await fs.rm(storageDir, { recursive: true, force: true }).catch(() => {});
  });

  it("enforces strict Postgres scoped search over published active transcript/notes only and revokes on unpublish", async () => {
    // Before publishing lectureA: Student A sees 0 lectures and cannot find draft/subjectB items
    const preSearch = await request(app)
      .get("/api/v1/lectures?q=Multi-Exit")
      .set("Cookie", studentACookie);
    expect(preSearch.status).toBe(200);
    expect(preSearch.body.data.items).toHaveLength(0);

    // Publish lectureA explicitly
    const pubRes = await request(app)
      .post(`/api/v1/lectures/${publishedLectureId}/publish`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf);
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.data.publicationStatus).toBe("PUBLISHED");
    expect(pubRes.body.data.processingStatus).toBe("COMPLETED");

    // Student A matches published lectureA via Devanagari transcript word AND notes term
    const hindiSearch = await request(app)
      .get(`/api/v1/lectures?q=${encodeURIComponent("स्थानीय")}`)
      .set("Cookie", studentACookie);
    expect(hindiSearch.status).toBe(200);
    expect(hindiSearch.body.data.items.map((l: { id: string }) => l.id)).toEqual([
      publishedLectureId,
    ]);

    const notesSearch = await request(app)
      .get("/api/v1/lectures?q=Multi-Exit")
      .set("Cookie", studentACookie);
    expect(notesSearch.status).toBe(200);
    expect(notesSearch.body.data.items.map((l: { id: string }) => l.id)).toEqual([
      publishedLectureId,
    ]);

    // Student A MUST NOT leak unreleased DRAFT notes content, DRAFT lecture title/transcript, or un-enrolled Subject B
    const leakDraftNotes = await request(app)
      .get("/api/v1/lectures?q=HiddenUnpublishedKeyword999")
      .set("Cookie", studentACookie);
    expect(leakDraftNotes.body.data.items).toHaveLength(0);

    const leakDraftTitle = await request(app)
      .get("/api/v1/lectures?q=ConfidentialDraftSecret777")
      .set("Cookie", studentACookie);
    expect(leakDraftTitle.body.data.items).toHaveLength(0);

    const leakDraftTranscript = await request(app)
      .get("/api/v1/lectures?q=LeakedDraftSegmentToken444")
      .set("Cookie", studentACookie);
    expect(leakDraftTranscript.body.data.items).toHaveLength(0);

    const leakOtherSubject = await request(app)
      .get("/api/v1/lectures?q=RTS")
      .set("Cookie", studentACookie);
    expect(leakOtherSubject.body.data.items).toHaveLength(0);

    // Student B IS enrolled in Subject B, so Student B finds CSMA CA Hidden Terminal (and not Subject A)
    const studentBList = await request(app).get("/api/v1/lectures").set("Cookie", studentBCookie);
    expect(studentBList.body.data.items.map((l: { id: string }) => l.id)).toEqual([
      otherSubjectPublishedLectureId,
    ]);

    // Teacher CAN search own draft lecture in Subject A
    const teacherDraftSearch = await request(app)
      .get("/api/v1/lectures?q=LeakedDraftSegmentToken444")
      .set("Cookie", teacherCookie);
    expect(teacherDraftSearch.body.data.items.map((l: { id: string }) => l.id)).toEqual([
      draftLectureId,
    ]);

    // Audio range 206 streaming against real LocalDiskStorageAdapter
    const rangeRes = await request(app)
      .get(`/api/v1/lectures/${publishedLectureId}/audio`)
      .set("Cookie", studentACookie)
      .set("Range", "bytes=0-9");
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers["content-range"]).toBe("bytes 0-9/36");

    // Unpublish immediately revokes Student A search & detail access
    const unpubRes = await request(app)
      .post(`/api/v1/lectures/${publishedLectureId}/unpublish`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf);
    expect(unpubRes.status).toBe(200);
    expect(unpubRes.body.data.publicationStatus).toBe("UNPUBLISHED");

    const postUnpubSearch = await request(app)
      .get("/api/v1/lectures?q=Multi-Exit")
      .set("Cookie", studentACookie);
    expect(postUnpubSearch.body.data.items).toHaveLength(0);
  });
});
