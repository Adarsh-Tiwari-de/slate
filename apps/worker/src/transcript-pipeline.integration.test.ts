import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { parseAppConfig } from "@slate/config";
import { OUTBOX_EVENT_PROCESSING_REQUESTED } from "@slate/contracts";
import { createDatabaseConnection, type DatabaseConnection, type Prisma } from "@slate/database";
import {
  FfmpegAudioPreprocessor,
  MockDiarizationProvider,
  MockTranscriptionProvider,
  NoopDiarizationProvider,
} from "@slate/providers";
import { LocalDiskStorageAdapter } from "@slate/storage";
import { config as loadDotenv } from "dotenv";
import pino from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RealAudioPipelineProcessor } from "./audio-pipeline-processor.js";
import { SlateProcessingWorker } from "./processing-worker.js";

const execFileAsync = promisify(execFile);
loadDotenv({ path: path.resolve(import.meta.dirname, "../../../.env") });

async function waitFor<T>(
  check: () => Promise<T | null | undefined>,
  timeoutMs = 20_000,
  intervalMs = 120,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await check();
    if (val !== null && val !== undefined) {
      return val;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out after ${timeoutMs}ms`);
}

describe("FFmpeg audio preprocessing, Hindi/English/Hinglish STT & diarization persistence", () => {
  let db: DatabaseConnection;
  let storageDir = "";
  let fixturesDir = "";
  const uniquePrefix = `slate_m5_int_${Date.now()}`;
  const courseCode = `M5INT-${Date.now()}`;
  let teacherId = "";
  let courseId = "";
  let semesterId = "";
  let subjectId = "";

  beforeAll(async () => {
    const config = parseAppConfig(process.env);
    storageDir = path.join(os.tmpdir(), `slate-m5-storage-${Date.now()}`);
    fixturesDir = path.join(os.tmpdir(), `slate-m5-fixtures-${Date.now()}`);
    await fs.mkdir(storageDir, { recursive: true });
    await fs.mkdir(fixturesDir, { recursive: true });

    db = createDatabaseConnection(config.databaseUrl);
    const teacher = await db.prisma.user.create({
      data: {
        email: `m5-teacher-${Date.now()}@slate.local`,
        displayName: "Dr. Nair",
        passwordHash: "unused",
        role: "TEACHER",
        status: "ACTIVE",
        mustChangePassword: false,
      },
    });
    teacherId = teacher.id;

    const course = await db.prisma.course.create({
      data: { code: courseCode, title: "Database Internals" },
    });
    courseId = course.id;
    const sem = await db.prisma.semester.create({
      data: { courseId, code: "2026-FALL", name: "Fall 2026", isActive: true },
    });
    semesterId = sem.id;
    const subj = await db.prisma.subject.create({
      data: { semesterId, code: "DB301", title: "Indexing & Queries" },
    });
    subjectId = subj.id;
  });

  afterAll(async () => {
    if (db) {
      const runIds = (
        await db.prisma.processingRun.findMany({
          where: { lecture: { courseId } },
          select: { id: true },
        })
      ).map((r) => r.id);
      await db.prisma.outboxEvent
        .deleteMany({ where: { aggregateId: { in: runIds } } })
        .catch(() => {});
      await db.prisma.lecture.deleteMany({ where: { courseId } }).catch(() => {});
      await db.prisma.subject.deleteMany({ where: { id: subjectId } }).catch(() => {});
      await db.prisma.semester.deleteMany({ where: { id: semesterId } }).catch(() => {});
      await db.prisma.course.deleteMany({ where: { id: courseId } }).catch(() => {});
      await db.prisma.user.deleteMany({ where: { id: teacherId } }).catch(() => {});
      await db.disconnect();
    }
    await fs.rm(storageDir, { recursive: true, force: true }).catch(() => {});
    await fs.rm(fixturesDir, { recursive: true, force: true }).catch(() => {});
  });

  it("preprocesses real audio with FFmpeg, reconciles multi-language transcript + speakers into Postgres, and respects NoopDiarization", async () => {
    const config = parseAppConfig(process.env);
    const logger = pino({ level: "silent" });
    const storage = new LocalDiskStorageAdapter(storageDir);
    const preprocessor = new FfmpegAudioPreprocessor(config.ffmpegPath, config.ffprobePath);

    // Synthesize 6-second real MP3 fixture with a 1-second middle pause so VAD + FFmpeg transcode & chunk cleanly
    const mp3Path = path.join(fixturesDir, "lecture-6s.mp3");
    await execFileAsync(config.ffmpegPath, [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=2.5",
      "-f",
      "lavfi",
      "-i",
      "anullsrc=r=44100:cl=mono:d=1",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=660:duration=2.5",
      "-filter_complex",
      "[0:a][1:a][2:a]concat=n=3:v=0:a=1",
      mp3Path,
    ]);
    const mp3Bytes = await fs.readFile(mp3Path);

    const createLectureAndJob = async (languageHint: "HI" | "EN" | "HINGLISH", title: string) => {
      const lectureId = crypto.randomUUID();
      const runId = crypto.randomUUID();
      const outboxEventId = crypto.randomUUID();
      const key = `lectures/${lectureId}/original.mp3`;
      const meta = await storage.putBuffer(key, mp3Bytes);

      await db.prisma.lecture.create({
        data: {
          id: lectureId,
          title,
          languageHint,
          courseId,
          semesterId,
          subjectId,
          ownerTeacherId: teacherId,
          processingStatus: "QUEUED",
          publicationStatus: "DRAFT",
          durationMs: 6000,
        },
      });
      await db.prisma.lectureAsset.create({
        data: {
          lectureId,
          kind: "ORIGINAL_AUDIO",
          storageKey: key,
          mimeType: "audio/mpeg",
          originalFilename: "lecture-6s.mp3",
          sizeBytes: meta.sizeBytes,
          sha256: meta.sha256,
          durationMs: 6000,
        },
      });
      await db.prisma.processingRun.create({
        data: {
          id: runId,
          lectureId,
          triggerType: "INITIAL_UPLOAD",
          status: "QUEUED",
          currentStage: "QUEUED",
          progressPercent: 0,
          createdByUserId: teacherId,
        },
      });
      await db.prisma.outboxEvent.create({
        data: {
          id: outboxEventId,
          eventType: OUTBOX_EVENT_PROCESSING_REQUESTED,
          aggregateType: "PROCESSING_RUN",
          aggregateId: runId,
          payload: {
            outboxEventId,
            lectureId,
            runId,
            triggerType: "INITIAL_UPLOAD",
            requestedByUserId: teacherId,
          } as unknown as Prisma.InputJsonValue,
          status: "PENDING",
        },
      });
      return { lectureId, runId };
    };

    const processorWithDia = new RealAudioPipelineProcessor({
      prisma: db.prisma,
      storage,
      config: { ...config, preprocessingChunkSeconds: 15, preprocessingChunkOverlapSeconds: 2 },
      preprocessor,
      sttProvider: new MockTranscriptionProvider(),
      diarizationProvider: new MockDiarizationProvider(),
      logger,
    });

    const worker1 = new SlateProcessingWorker(db.prisma, processorWithDia, logger, {
      redisUrl: config.redisUrl,
      queuePrefix: uniquePrefix,
      concurrency: 1,
      maxAttempts: 2,
      outboxPollIntervalMs: 120,
    });

    try {
      await worker1.start();
      const hinglish = await createLectureAndJob("HINGLISH", "Hinglish B+ Tree Lecture");
      await worker1.reconciler.reconcileOnce();

      const completed = await waitFor(async () => {
        const r = await db.prisma.processingRun.findUnique({ where: { id: hinglish.runId } });
        return r?.status === "SUCCEEDED" ? r : null;
      });
      expect(completed.currentStage).toBe("REVIEW_REQUIRED");

      const lectureRow = await db.prisma.lecture.findUnique({
        where: { id: hinglish.lectureId },
        include: {
          assets: true,
          transcriptVersions: {
            include: {
              speakers: true,
              segments: { orderBy: { sequenceNumber: "asc" } },
            },
          },
        },
      });
      expect(lectureRow?.processingStatus).toBe("REVIEW_REQUIRED");
      expect(lectureRow?.publicationStatus).toBe("DRAFT");
      expect(lectureRow?.assets.some((a) => a.kind === "PREPROCESSED_WAV")).toBe(true);
      expect(lectureRow?.transcriptVersions).toHaveLength(1);
      const tv = lectureRow!.transcriptVersions[0]!;
      expect(lectureRow?.activeTranscriptVersionId).toBe(tv.id);
      expect(tv.status).toBe("CURRENT");
      expect(tv.languageMode).toBe("HINGLISH");
      expect(tv.languageDetected).toEqual(["hi", "en"]);
      expect(tv.speakers).toHaveLength(2);
      expect(tv.segments.length).toBeGreaterThanOrEqual(3);
      expect(tv.segments[0]!.startMs).toBeGreaterThanOrEqual(0);
      expect(tv.segments[0]!.endMs).toBeGreaterThanOrEqual(tv.segments[0]!.startMs);
    } finally {
      await worker1.queue.obliterate({ force: true }).catch(() => {});
      await worker1.stop();
    }

    // Worker 2 with NoopDiarizationProvider -> HI Devanagari fixture without fabricated speaker labels
    const uniquePrefix2 = `${uniquePrefix}_nodia`;
    const processorNoDia = new RealAudioPipelineProcessor({
      prisma: db.prisma,
      storage,
      config,
      preprocessor,
      sttProvider: new MockTranscriptionProvider(),
      diarizationProvider: new NoopDiarizationProvider(),
      logger,
    });
    const worker2 = new SlateProcessingWorker(db.prisma, processorNoDia, logger, {
      redisUrl: config.redisUrl,
      queuePrefix: uniquePrefix2,
      concurrency: 1,
      maxAttempts: 2,
      outboxPollIntervalMs: 120,
    });

    try {
      await worker2.start();
      const hindi = await createLectureAndJob("HI", "Hindi DBMS Keys");
      await worker2.reconciler.reconcileOnce();

      await waitFor(async () => {
        const r = await db.prisma.processingRun.findUnique({ where: { id: hindi.runId } });
        return r?.status === "SUCCEEDED" ? r : null;
      });

      const tvHi = await db.prisma.transcriptVersion.findFirstOrThrow({
        where: { lectureId: hindi.lectureId },
        include: { speakers: true, segments: true },
      });
      expect(tvHi.languageMode).toBe("HINDI");
      expect(tvHi.speakers).toHaveLength(0);
      expect(tvHi.segments.every((s) => s.speakerId === null)).toBe(true);
    } finally {
      await worker2.queue.obliterate({ force: true }).catch(() => {});
      await worker2.stop();
    }
  }, 35_000);
});
