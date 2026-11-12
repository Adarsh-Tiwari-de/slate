import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { parseAppConfig } from "@slate/config";
import { createDatabaseConnection, type DatabaseConnection } from "@slate/database";
import {
  createAudioProviderSuite,
  MockNotesProvider,
  NoopDiarizationProvider,
} from "@slate/providers";
import { LocalDiskStorageAdapter } from "@slate/storage";
import { config as loadDotenv } from "dotenv";
import pino from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RealAudioPipelineProcessor } from "./audio-pipeline-processor.js";

const execFileAsync = promisify(execFile);
loadDotenv({ path: path.resolve(import.meta.dirname, "../../../.env") });

describe("Milestone 7 audio -> transcript -> structured notes worker persistence & overwrite guard", () => {
  let db: DatabaseConnection | null = null;
  let storageDir = "";
  let fixturesDir = "";
  const testCourseCode = `W7INT-${Date.now()}`;
  const teacherEmail = "worker-m7-teacher@slate.local";

  async function cleanup(conn: DatabaseConnection) {
    await conn.prisma.lecture.deleteMany({ where: { course: { code: testCourseCode } } });
    await conn.prisma.subject.deleteMany({
      where: { semester: { course: { code: testCourseCode } } },
    });
    await conn.prisma.semester.deleteMany({ where: { course: { code: testCourseCode } } });
    await conn.prisma.course.deleteMany({ where: { code: testCourseCode } });
    await conn.prisma.user.deleteMany({ where: { email: teacherEmail } });
  }

  beforeAll(async () => {
    storageDir = path.join(os.tmpdir(), `slate-w7-storage-${Date.now()}`);
    fixturesDir = path.join(os.tmpdir(), `slate-w7-fixtures-${Date.now()}`);
    await fs.mkdir(fixturesDir, { recursive: true });
    const config = parseAppConfig(process.env);
    db = createDatabaseConnection(config.databaseUrl);
    await cleanup(db);
  });

  afterAll(async () => {
    if (db) {
      await cleanup(db).catch(() => {});
      await db.disconnect();
    }
    await fs.rm(storageDir, { recursive: true, force: true }).catch(() => {});
    await fs.rm(fixturesDir, { recursive: true, force: true }).catch(() => {});
  });

  it("generates grounded structured notes from transcript and preserves TEACHER_EDIT notes unless confirmed", async () => {
    const config = parseAppConfig({
      ...process.env,
      STT_PROVIDER: "mock",
      DIARIZATION_PROVIDER: "none",
      NOTES_PROVIDER: "mock",
    });

    const fixturePath = path.join(fixturesDir, "lecture.wav");
    await execFileAsync(config.ffmpegPath, [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=2",
      "-ar",
      "16000",
      "-ac",
      "1",
      fixturePath,
    ]);
    const wavBytes = await fs.readFile(fixturePath);

    const teacher = await db!.prisma.user.create({
      data: {
        email: teacherEmail,
        displayName: "Prof. Rao",
        passwordHash: "hash",
        role: "TEACHER",
        status: "ACTIVE",
        mustChangePassword: false,
      },
    });
    const course = await db!.prisma.course.create({
      data: { code: testCourseCode, title: "Computer Networks" },
    });
    const semester = await db!.prisma.semester.create({
      data: { courseId: course.id, code: "2026-AUT", name: "Autumn 2026", isActive: true },
    });
    const subject = await db!.prisma.subject.create({
      data: { semesterId: semester.id, code: "CN-301", title: "Routing" },
    });

    const lecture = await db!.prisma.lecture.create({
      data: {
        courseId: course.id,
        semesterId: semester.id,
        subjectId: subject.id,
        ownerTeacherId: teacher.id,
        title: "TCP Congestion Control",
        languageHint: "HINGLISH",
        processingStatus: "QUEUED",
        publicationStatus: "DRAFT",
      },
    });

    const storage = new LocalDiskStorageAdapter(storageDir);
    const key = `lectures/${lecture.id}/orig.wav`;
    await storage.putStream(
      key,
      (await import("node:fs")).createReadStream(fixturePath),
      1024 * 1024,
    );

    await db!.prisma.lectureAsset.create({
      data: {
        lectureId: lecture.id,
        kind: "ORIGINAL_AUDIO",
        storageKey: key,
        mimeType: "audio/wav",
        originalFilename: "orig.wav",
        sizeBytes: wavBytes.byteLength,
        sha256: crypto.createHash("sha256").update(wavBytes).digest("hex"),
      },
    });

    const run1 = await db!.prisma.processingRun.create({
      data: {
        lectureId: lecture.id,
        triggerType: "INITIAL_UPLOAD",
        status: "RUNNING",
        currentStage: "QUEUED",
        progressPercent: 0,
        createdByUserId: teacher.id,
      },
    });

    const providers = createAudioProviderSuite(config);
    const processor = new RealAudioPipelineProcessor({
      prisma: db!.prisma,
      storage,
      config,
      preprocessor: providers.preprocessor,
      sttProvider: providers.sttProvider,
      diarizationProvider: new NoopDiarizationProvider(),
      notesProvider: new MockNotesProvider(),
      logger: pino({ level: "silent" }),
    });

    await processor.processRun({
      lectureId: lecture.id,
      runId: run1.id,
      triggerType: "INITIAL_UPLOAD",
      attemptNumber: 1,
      reportProgress: async () => {},
      throwIfCancelled: async () => {},
    });

    const notesV1 = await db!.prisma.notesVersion.findFirstOrThrow({
      where: { lectureId: lecture.id, status: "CURRENT" },
    });
    expect(notesV1.versionNumber).toBe(1);
    expect(notesV1.source).toBe("MACHINE");
    expect(notesV1.renderedMarkdown).toContain("TCP Congestion Control");

    const updatedLecture = await db!.prisma.lecture.findUniqueOrThrow({
      where: { id: lecture.id },
    });
    expect(updatedLecture.activeNotesVersionId).toBe(notesV1.id);
    expect(notesV1.transcriptVersionId).toBe(updatedLecture.activeTranscriptVersionId);

    // Create a TEACHER_EDIT notes v2; unconfirmed REPROCESS_NOTES must save DRAFT without clobbering v2
    await db!.prisma.notesVersion.update({
      where: { id: notesV1.id },
      data: { status: "SUPERSEDED" },
    });
    const notesV2 = await db!.prisma.notesVersion.create({
      data: {
        lectureId: lecture.id,
        transcriptVersionId: notesV1.transcriptVersionId,
        versionNumber: 2,
        source: "TEACHER_EDIT",
        status: "CURRENT",
        languageMode: notesV1.languageMode,
        contentJson: notesV1.contentJson as object,
        renderedMarkdown: "# Teacher Edited TCP Notes",
        createdByUserId: teacher.id,
      },
    });
    await db!.prisma.lecture.update({
      where: { id: lecture.id },
      data: { activeNotesVersionId: notesV2.id },
    });

    await db!.prisma.processingRun.update({
      where: { id: run1.id },
      data: {
        status: "SUCCEEDED",
        currentStage: "REVIEW_REQUIRED",
        progressPercent: 100,
        finishedAt: new Date(),
      },
    });

    const run2 = await db!.prisma.processingRun.create({
      data: {
        lectureId: lecture.id,
        triggerType: "REPROCESS_NOTES",
        status: "RUNNING",
        currentStage: "QUEUED",
        progressPercent: 0,
        providerSnapshot: {
          notesRequest: { targetLanguageMode: "ENGLISH", confirmOverwriteEdited: false },
        },
        createdByUserId: teacher.id,
      },
    });

    await processor.processRun({
      lectureId: lecture.id,
      runId: run2.id,
      triggerType: "REPROCESS_NOTES",
      attemptNumber: 1,
      reportProgress: async () => {},
      throwIfCancelled: async () => {},
    });

    const afterUnconfirmed = await db!.prisma.notesVersion.findMany({
      where: { lectureId: lecture.id },
      orderBy: { versionNumber: "asc" },
    });
    expect(afterUnconfirmed).toHaveLength(3);
    expect(afterUnconfirmed[1]!.status).toBe("CURRENT"); // Teacher edit preserved!
    expect(afterUnconfirmed[2]!.status).toBe("DRAFT");

    await db!.prisma.processingRun.update({
      where: { id: run2.id },
      data: {
        status: "SUCCEEDED",
        currentStage: "REVIEW_REQUIRED",
        progressPercent: 100,
        finishedAt: new Date(),
      },
    });

    const run3 = await db!.prisma.processingRun.create({
      data: {
        lectureId: lecture.id,
        triggerType: "REPROCESS_NOTES",
        status: "RUNNING",
        currentStage: "QUEUED",
        progressPercent: 0,
        providerSnapshot: {
          notesRequest: { targetLanguageMode: "ENGLISH", confirmOverwriteEdited: true },
        },
        createdByUserId: teacher.id,
      },
    });

    await processor.processRun({
      lectureId: lecture.id,
      runId: run3.id,
      triggerType: "REPROCESS_NOTES",
      attemptNumber: 1,
      reportProgress: async () => {},
      throwIfCancelled: async () => {},
    });

    const afterConfirmed = await db!.prisma.notesVersion.findMany({
      where: { lectureId: lecture.id },
      orderBy: { versionNumber: "asc" },
    });
    expect(afterConfirmed).toHaveLength(4);
    expect(afterConfirmed[1]!.status).toBe("SUPERSEDED");
    expect(afterConfirmed[3]!.status).toBe("CURRENT");
    expect(afterConfirmed[3]!.languageMode).toBe("ENGLISH");
  });
});
