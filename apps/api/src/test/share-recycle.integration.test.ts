import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseAppConfig } from "@slate/config";
import { createDatabaseConnection, type DatabaseConnection } from "@slate/database";
import { LocalDiskStorageAdapter } from "@slate/storage";
import { config as loadDotenv } from "dotenv";
import type { Express } from "express";
import { Redis } from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { FfprobeAudioInspector } from "../lib/audio-inspection.js";
import { hashPassword } from "../lib/crypto.js";
import { createLogger } from "../lib/logger.js";
import { PrismaAcademicsStore } from "../persistence/prisma-academics-store.js";
import { PrismaLecturesStore } from "../persistence/prisma-lectures-store.js";
import { PrismaNotesStore } from "../persistence/prisma-notes-store.js";
import { PrismaShareRecycleStore } from "../persistence/prisma-share-recycle-store.js";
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
import { NotesService } from "../services/notes-service.js";
import { ShareRecycleService } from "../services/share-recycle-service.js";
import { TranscriptService } from "../services/transcript-service.js";

loadDotenv({ path: path.resolve(import.meta.dirname, "../../../../.env") });

function firstCookie(header: string[] | string | undefined): string {
  const arr = Array.isArray(header) ? header : header ? [header] : [];
  return arr[0]?.split(";")[0] ?? "";
}

describe("API Milestone 9 PostgreSQL share links & recycle bin integration", () => {
  let db: DatabaseConnection | null = null;
  let redis: Redis | null = null;
  let storageDir = "";
  let app: Express;

  const courseCode = `M9INT-${Date.now()}`;
  const emails = [
    "int9-admin@slate.local",
    "int9-teacher-owner@slate.local",
    "int9-teacher-other@slate.local",
  ];

  let lectureId = "";
  let assetStorageKey = "";
  let adminCookie = "";
  let adminCsrf = "";
  let ownerCookie = "";
  let ownerCsrf = "";
  let otherTeacherCookie = "";
  let otherTeacherCsrf = "";

  async function cleanup(conn: DatabaseConnection) {
    const lectures = await conn.prisma.lecture.findMany({
      where: { course: { code: courseCode } },
      select: { id: true },
    });
    const ids = lectures.map((l) => l.id);
    if (ids.length > 0) {
      await conn.prisma.notesVersion.deleteMany({ where: { lectureId: { in: ids } } });
      await conn.prisma.transcriptVersion.deleteMany({ where: { lectureId: { in: ids } } });
      await conn.prisma.lecture.deleteMany({ where: { id: { in: ids } } });
    }
    await conn.prisma.subject.deleteMany({
      where: { semester: { course: { code: courseCode } } },
    });
    await conn.prisma.semester.deleteMany({ where: { course: { code: courseCode } } });
    await conn.prisma.course.deleteMany({ where: { code: courseCode } });
    await conn.prisma.user.deleteMany({ where: { email: { in: emails } } });
  }

  beforeAll(async () => {
    const config = parseAppConfig(process.env);
    db = createDatabaseConnection(config.databaseUrl);
    redis = new Redis(config.redisUrl);
    await cleanup(db);

    storageDir = path.join(os.tmpdir(), `slate-m9-int-${Date.now()}`);
    const storage = new LocalDiskStorageAdapter(storageDir);
    const auditService = new AuditService(new PrismaAuditStore(db.prisma));

    const passwordHash = await hashPassword("SlatePass123!");
    const admin = await db.prisma.user.create({
      data: {
        email: emails[0]!,
        displayName: "Int9 Admin",
        role: "ADMIN",
        passwordHash,
        mustChangePassword: false,
      },
    });
    const ownerTeacher = await db.prisma.user.create({
      data: {
        email: emails[1]!,
        displayName: "Int9 Owner Teacher",
        role: "TEACHER",
        passwordHash,
        mustChangePassword: false,
      },
    });
    const otherTeacher = await db.prisma.user.create({
      data: {
        email: emails[2]!,
        displayName: "Int9 Other Teacher",
        role: "TEACHER",
        passwordHash,
        mustChangePassword: false,
      },
    });

    const course = await db.prisma.course.create({
      data: { code: courseCode, title: "M9 Live Lifecycle Course" },
    });
    const semester = await db.prisma.semester.create({
      data: { courseId: course.id, code: "S1", name: "Semester 1", isActive: true },
    });
    const subject = await db.prisma.subject.create({
      data: { semesterId: semester.id, code: "SUB9", title: "Distributed Systems" },
    });
    await db.prisma.teacherAssignment.createMany({
      data: [
        { teacherId: ownerTeacher.id, subjectId: subject.id, assignedById: admin.id },
        { teacherId: otherTeacher.id, subjectId: subject.id, assignedById: admin.id },
      ],
    });

    assetStorageKey = `lectures/${Date.now()}/audio.wav`;
    await storage.putBuffer(assetStorageKey, Buffer.from("RIFF_M9_AUDIO_PAYLOAD"));

    const lecture = await db.prisma.lecture.create({
      data: {
        title: "Consensus Algorithms",
        description: "Raft and Paxos walkthrough",
        languageHint: "EN",
        courseId: course.id,
        semesterId: semester.id,
        subjectId: subject.id,
        ownerTeacherId: ownerTeacher.id,
        processingStatus: "COMPLETED",
        publicationStatus: "PUBLISHED",
        publishedAt: new Date(),
        publishedById: ownerTeacher.id,
        durationMs: 60_000,
      },
    });
    lectureId = lecture.id;

    await db.prisma.lectureAsset.create({
      data: {
        lectureId,
        kind: "ORIGINAL_AUDIO",
        storageKey: assetStorageKey,
        mimeType: "audio/wav",
        originalFilename: "consensus.wav",
        sizeBytes: 21,
        sha256: crypto.createHash("sha256").update("RIFF_M9_AUDIO_PAYLOAD").digest("hex"),
        durationMs: 60_000,
      },
    });

    const tv = await db.prisma.transcriptVersion.create({
      data: {
        lectureId,
        versionNumber: 1,
        source: "MACHINE",
        status: "CURRENT",
        languageDetected: ["en"],
        languageMode: "ENGLISH",
        providerId: "mock-stt",
        speakers: {
          create: {
            providerLabel: "SPEAKER_00",
            displayLabel: "Int9 Owner Teacher",
            speakerKind: "TEACHER",
            isPrimaryTeacher: true,
          },
        },
        segments: {
          create: {
            sequenceNumber: 0,
            startMs: 0,
            endMs: 5000,
            text: "Raft elects a single leader per term.",
            languageCode: "en",
          },
        },
      },
    });

    const nv = await db.prisma.notesVersion.create({
      data: {
        lectureId,
        transcriptVersionId: tv.id,
        versionNumber: 1,
        source: "MACHINE",
        status: "CURRENT",
        languageMode: "ENGLISH",
        schemaVersion: 1,
        contentJson: {
          schemaVersion: 1,
          title: "Consensus Algorithms",
          overview: "Leader election and log replication in Raft.",
          learningObjectives: ["Understand Raft terms"],
          sections: [
            {
              heading: "Leader Election",
              summary: "Nodes elect one leader per term via majority votes.",
              keyPoints: ["Randomized election timeouts avoid split votes."],
              definitions: [],
              examples: [],
              sourceSegmentIds: [],
            },
          ],
          importantTerms: [
            { term: "Leader Election", explanation: "Single leader chosen per term." },
          ],
          recap: ["Only one leader per term."],
          questionsForRevision: ["Why does Raft randomize election timeouts?"],
        },
        renderedMarkdown: "# Consensus Algorithms\n\nOnly one leader per term.",
      },
    });

    await db.prisma.lecture.update({
      where: { id: lectureId },
      data: {
        activeTranscriptVersionId: tv.id,
        activeNotesVersionId: nv.id,
      },
    });

    app = createApp({
      config,
      logger: createLogger("silent"),
      authService: new AuthService(new PrismaAuthStore(db.prisma), auditService, {
        sessionSecret: config.sessionSecret,
        sessionIdleTtlMinutes: config.sessionIdleTtlMinutes,
        sessionAbsoluteTtlHours: config.sessionAbsoluteTtlHours,
      }),
      auditService,
      healthService: new HealthService(new PostgresRedisHealthProbe(db.prisma, redis)),
      academicsService: new AcademicsService(new PrismaAcademicsStore(db.prisma), auditService),
      lecturesService: new LecturesService(
        new PrismaLecturesStore(db.prisma),
        storage,
        new FfprobeAudioInspector(config.ffprobePath),
        auditService,
        {
          maxAudioUploadBytes: config.maxAudioUploadBytes,
          maxAudioDurationSeconds: config.maxAudioDurationSeconds,
          studentAudioPlaybackEnabled: config.studentAudioPlaybackEnabled,
        },
      ),
      transcriptService: new TranscriptService(new PrismaTranscriptStore(db.prisma), auditService),
      notesService: new NotesService(new PrismaNotesStore(db.prisma), auditService),
      shareRecycleService: new ShareRecycleService(
        new PrismaShareRecycleStore(db.prisma),
        storage,
        auditService,
        {
          appOrigin: config.appOrigin,
          trashRetentionDays: config.trashRetentionDays,
        },
      ),
      enableRequestLogging: false,
    });

    const loginAdmin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: emails[0], password: "SlatePass123!" });
    adminCookie = firstCookie(loginAdmin.headers["set-cookie"]);
    adminCsrf = loginAdmin.body.data.csrfToken as string;

    const loginOwner = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: emails[1], password: "SlatePass123!" });
    ownerCookie = firstCookie(loginOwner.headers["set-cookie"]);
    ownerCsrf = loginOwner.body.data.csrfToken as string;

    const loginOther = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: emails[2], password: "SlatePass123!" });
    otherTeacherCookie = firstCookie(loginOther.headers["set-cookie"]);
    otherTeacherCsrf = loginOther.body.data.csrfToken as string;
  });

  afterAll(async () => {
    if (db) {
      await cleanup(db);
      await db.disconnect();
    }
    if (redis) {
      redis.disconnect();
    }
    if (storageDir) {
      await fs.rm(storageDir, { recursive: true, force: true });
    }
  });

  it("hashes share tokens in PostgreSQL, enforces trash/restore ownership, and purges notes+transcripts+storage cleanly after retention", async () => {
    const conn = db!;
    const createRes = await request(app)
      .post(`/api/v1/lectures/${lectureId}/share-links`)
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf)
      .send({ label: "Live PG Share" });
    expect(createRes.status).toBe(201);
    const rawToken = createRes.body.data.token as string;
    const shareLinkId = createRes.body.data.shareLink.id as string;

    const dbLink = await conn.prisma.shareLink.findUnique({ where: { id: shareLinkId } });
    expect(dbLink).not.toBeNull();
    expect(dbLink!.tokenHash).toBe(crypto.createHash("sha256").update(rawToken).digest("hex"));
    expect(dbLink!.tokenHash).not.toBe(rawToken);

    const publicHit = await request(app).get(`/api/v1/shared/${rawToken}`);
    expect(publicHit.status).toBe(200);
    expect(publicHit.body.data.lecture.title).toBe("Consensus Algorithms");
    expect(publicHit.body.data.transcript.segments[0].text).toContain("Raft");
    expect(publicHit.body.data.notes.content.overview).toContain("Leader election");

    // Revoke link immediately
    const revokeRes = await request(app)
      .delete(`/api/v1/lectures/${lectureId}/share-links/${shareLinkId}`)
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf);
    expect(revokeRes.status).toBe(204);
    expect((await request(app).get(`/api/v1/shared/${rawToken}`)).status).toBe(404);

    // Owner trashes lecture
    const trashRes = await request(app)
      .delete(`/api/v1/lectures/${lectureId}`)
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf);
    expect(trashRes.status).toBe(204);

    // Other teacher on same subject cannot restore (403)
    const otherRestore = await request(app)
      .post(`/api/v1/lectures/${lectureId}/restore`)
      .set("Cookie", otherTeacherCookie)
      .set("X-CSRF-Token", otherTeacherCsrf);
    expect(otherRestore.status).toBe(403);

    // Simulate expired retention deadline in PostgreSQL -> Admin purges lecture + storage
    await conn.prisma.lecture.update({
      where: { id: lectureId },
      data: { purgeAfter: new Date(Date.now() - 60_000) },
    });

    const purgeRes = await request(app)
      .post(`/api/v1/admin/lectures/${lectureId}/purge`)
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf);
    expect(purgeRes.status).toBe(204);

    expect(await conn.prisma.lecture.findUnique({ where: { id: lectureId } })).toBeNull();
    expect(await conn.prisma.shareLink.findUnique({ where: { id: shareLinkId } })).toBeNull();
    const assetExists = await fs
      .access(path.join(storageDir, assetStorageKey))
      .then(() => true)
      .catch(() => false);
    expect(assetExists).toBe(false);

    const purgeAudit = await conn.prisma.auditEvent.findFirst({
      where: { action: "LECTURE_PERMANENTLY_PURGED", resourceId: lectureId },
    });
    expect(purgeAudit).not.toBeNull();
  });
});
