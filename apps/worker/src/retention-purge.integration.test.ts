import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseAppConfig } from "@slate/config";
import { createDatabaseConnection, type DatabaseConnection } from "@slate/database";
import { computePurgeAfterDate } from "@slate/domain";
import { LocalDiskStorageAdapter, type StorageAdapter } from "@slate/storage";
import { config as loadDotenv } from "dotenv";
import pino from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RetentionPurgeService } from "./retention-purge.js";

loadDotenv({ path: path.resolve(import.meta.dirname, "../../../.env") });

describe("Milestone 9 worker retention purge service integration", () => {
  let db: DatabaseConnection | null = null;
  let storageDir = "";
  const testCourseCode = `W9INT-${Date.now()}`;
  const teacherEmail = "worker-m9-teacher@slate.local";

  async function cleanup(conn: DatabaseConnection) {
    const lectures = await conn.prisma.lecture.findMany({
      where: { course: { code: testCourseCode } },
      select: { id: true },
    });
    const ids = lectures.map((l) => l.id);
    if (ids.length > 0) {
      await conn.prisma.auditEvent.deleteMany({ where: { resourceId: { in: ids } } });
      await conn.prisma.notesVersion.deleteMany({ where: { lectureId: { in: ids } } });
      await conn.prisma.transcriptVersion.deleteMany({ where: { lectureId: { in: ids } } });
      await conn.prisma.lecture.deleteMany({ where: { id: { in: ids } } });
    }
    await conn.prisma.subject.deleteMany({
      where: { semester: { course: { code: testCourseCode } } },
    });
    await conn.prisma.semester.deleteMany({ where: { course: { code: testCourseCode } } });
    await conn.prisma.course.deleteMany({ where: { code: testCourseCode } });
    await conn.prisma.user.deleteMany({ where: { email: teacherEmail } });
  }

  beforeAll(async () => {
    storageDir = path.join(os.tmpdir(), `slate-w9-storage-${Date.now()}`);
    const config = parseAppConfig(process.env);
    db = createDatabaseConnection(config.databaseUrl);
    await cleanup(db);
  });

  afterAll(async () => {
    if (db) {
      await cleanup(db);
      await db.disconnect();
    }
    if (storageDir) {
      await fs.rm(storageDir, { recursive: true, force: true });
    }
  });

  it("retains trashed lectures at 29 days, preserves DB row if storage fails, and purges permanently at 31 days", async () => {
    const conn = db!;
    const diskStorage = new LocalDiskStorageAdapter(storageDir);
    const logger = pino({ level: "silent" });

    const teacher = await conn.prisma.user.create({
      data: {
        email: teacherEmail,
        displayName: "Worker M9 Teacher",
        role: "TEACHER",
        passwordHash: "hash",
        mustChangePassword: false,
      },
    });
    const course = await conn.prisma.course.create({
      data: { code: testCourseCode, title: "M9 Purge Test Course" },
    });
    const semester = await conn.prisma.semester.create({
      data: { courseId: course.id, code: "S1", name: "Semester 1", isActive: true },
    });
    const subject = await conn.prisma.subject.create({
      data: { semesterId: semester.id, code: "SUBW9", title: "Operating Systems" },
    });

    const storageKey = `lectures/${Date.now()}/deleted-audio.wav`;
    await diskStorage.putBuffer(storageKey, Buffer.from("RIFF_EXPIRED_AUDIO"));

    const deletedAt = new Date("2026-10-01T00:00:00.000Z");
    const purgeAfter = computePurgeAfterDate(deletedAt, 30);

    const lecture = await conn.prisma.lecture.create({
      data: {
        title: "Virtual Memory Paging",
        languageHint: "EN",
        courseId: course.id,
        semesterId: semester.id,
        subjectId: subject.id,
        ownerTeacherId: teacher.id,
        processingStatus: "COMPLETED",
        publicationStatus: "TRASHED",
        preTrashPublicationStatus: "PUBLISHED",
        deletedById: teacher.id,
        deletedAt,
        purgeAfter,
      },
    });

    await conn.prisma.lectureAsset.create({
      data: {
        lectureId: lecture.id,
        kind: "ORIGINAL_AUDIO",
        storageKey,
        mimeType: "audio/wav",
        originalFilename: "paging.wav",
        sizeBytes: 18,
        sha256: crypto.createHash("sha256").update("RIFF_EXPIRED_AUDIO").digest("hex"),
      },
    });

    const tv = await conn.prisma.transcriptVersion.create({
      data: {
        lectureId: lecture.id,
        versionNumber: 1,
        source: "MACHINE",
        status: "CURRENT",
        languageDetected: ["en"],
        languageMode: "ENGLISH",
        segments: {
          create: { sequenceNumber: 0, startMs: 0, endMs: 2000, text: "TLB hit ratio matters." },
        },
      },
    });

    await conn.prisma.notesVersion.create({
      data: {
        lectureId: lecture.id,
        transcriptVersionId: tv.id,
        versionNumber: 1,
        source: "MACHINE",
        status: "CURRENT",
        languageMode: "ENGLISH",
        schemaVersion: 1,
        contentJson: {
          schemaVersion: 1,
          title: "Virtual Memory Paging",
          overview: "Overview of paging and TLBs.",
          learningObjectives: [],
          sections: [
            {
              heading: "Paging",
              summary: "Page tables map virtual pages to frames.",
              keyPoints: ["TLB caches recent translations."],
              definitions: [],
              examples: [],
              sourceSegmentIds: [],
            },
          ],
          importantTerms: [],
          recap: [],
          questionsForRevision: [],
        },
        renderedMarkdown: "# Virtual Memory Paging",
      },
    });

    // At 29 days, nothing is purged
    const day29 = new Date("2026-10-30T23:59:59.000Z");
    const healthyService = new RetentionPurgeService(conn.prisma, diskStorage, logger);
    const day29Result = await healthyService.runOnce(day29);
    expect(day29Result).toEqual({ inspected: 0, purged: 0, failed: 0 });
    expect(await conn.prisma.lecture.findUnique({ where: { id: lecture.id } })).not.toBeNull();

    // At 31 days with storage delete error, DB row stays preserved for retry
    const day31 = new Date("2026-11-01T00:00:01.000Z");
    const failingStorage: StorageAdapter = {
      putBuffer: (k, d) => diskStorage.putBuffer(k, d),
      putStream: (k, s, m) => diskStorage.putStream(k, s, m),
      getBuffer: (k) => diskStorage.getBuffer(k),
      createReadStream: (k, o) => diskStorage.createReadStream(k, o),
      headObject: (k) => diskStorage.headObject(k),
      materializeLocalPath: (k) => diskStorage.materializeLocalPath(k),
      deleteObject: async () => {
        throw new Error("Simulated transient disk failure");
      },
    };
    const failingService = new RetentionPurgeService(conn.prisma, failingStorage, logger);
    const failResult = await failingService.runOnce(day31);
    expect(failResult).toEqual({ inspected: 1, purged: 0, failed: 1 });
    expect(await conn.prisma.lecture.findUnique({ where: { id: lecture.id } })).not.toBeNull();

    // Retry with healthy storage removes audio file, removes lecture + notes + transcript, records audit event
    const retryResult = await healthyService.runOnce(day31);
    expect(retryResult).toEqual({ inspected: 1, purged: 1, failed: 0 });
    expect(await conn.prisma.lecture.findUnique({ where: { id: lecture.id } })).toBeNull();
    expect(
      await fs
        .access(path.join(storageDir, storageKey))
        .then(() => true)
        .catch(() => false),
    ).toBe(false);

    const audit = await conn.prisma.auditEvent.findFirst({
      where: { action: "LECTURE_PERMANENTLY_PURGED", resourceId: lecture.id },
    });
    expect(audit).not.toBeNull();
  });
});
