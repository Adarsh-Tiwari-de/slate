import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { parseAppConfig } from "@slate/config";
import type { LectureDetailDto } from "@slate/contracts";
import { createApp } from "../app.js";
import { createLogger } from "../lib/logger.js";
import { AcademicsService } from "../services/academics-service.js";
import { AuditService } from "../services/audit-service.js";
import { AuthService } from "../services/auth-service.js";
import { HealthService } from "../services/health-service.js";
import { LecturesService } from "../services/lectures-service.js";
import { NotesService } from "../services/notes-service.js";
import { ProcessingService } from "../services/processing-service.js";
import { TranscriptService } from "../services/transcript-service.js";
import { InMemoryNotesStore } from "./in-memory-notes-store.js";
import {
  InMemoryProcessingQueueClient,
  InMemoryProcessingStore,
  InMemoryStorageAdapter,
  StubAudioInspector,
  TestAcademicsStore,
  TestAuditStore,
  TestAuthStore,
  TestHealthProbe,
  TestLecturesStore,
} from "./in-memory-test-doubles.js";
import { InMemoryTranscriptStore } from "./in-memory-transcript-store.js";

function buildMinimalWavHeader(bodyBytes = 128): Buffer {
  const buf = Buffer.alloc(44 + bodyBytes);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + bodyBytes, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(bodyBytes, 40);
  return buf;
}

function firstCookie(header: string[] | string | undefined): string {
  const arr = Array.isArray(header) ? header : header ? [header] : [];
  expect(arr.length).toBeGreaterThan(0);
  return arr[0]!.split(";")[0]!;
}

describe("Milestone 8 publication, unpublish revocation, preview, range audio & exports routes", () => {
  let app: Express;
  let lecturesStore: TestLecturesStore;
  let transcriptStore: InMemoryTranscriptStore;
  let notesStore: InMemoryNotesStore;
  let storage: InMemoryStorageAdapter;

  let subjectId = "";
  let lectureId = "";
  let teacherCookie = "";
  let teacherCsrf = "";
  let studentCookie = "";
  let outsiderCookie = "";

  async function setupHarness(studentAudioPlaybackEnabled: boolean) {
    const logger = createLogger("silent");
    const authStore = new TestAuthStore();
    const academicsStore = new TestAcademicsStore(authStore);
    const auditStore = new TestAuditStore();
    lecturesStore = new TestLecturesStore(authStore, academicsStore);
    const queueClient = new InMemoryProcessingQueueClient();
    const processingStore = new InMemoryProcessingStore(lecturesStore);
    transcriptStore = new InMemoryTranscriptStore(processingStore);
    notesStore = new InMemoryNotesStore(processingStore, transcriptStore);
    storage = new InMemoryStorageAdapter();

    const adminHash = await argon2.hash("AdminPass123!", { type: argon2.argon2id });
    const teacherHash = await argon2.hash("TeacherPass123!", { type: argon2.argon2id });
    const studentHash = await argon2.hash("StudentPass123!", { type: argon2.argon2id });

    const adminId = "00000000-0000-4000-8000-000000000001";
    const teacherId = "00000000-0000-4000-8000-000000000002";
    const studentId = "00000000-0000-4000-8000-000000000003";
    const outsiderId = "00000000-0000-4000-8000-000000000004";

    authStore.seedUser({
      id: adminId,
      email: "admin8@slate.local",
      displayName: "Admin 8",
      role: "ADMIN",
      status: "ACTIVE",
      passwordHash: adminHash,
      mustChangePassword: false,
      lastLoginAt: null,
    });
    authStore.seedUser({
      id: teacherId,
      email: "teacher8@slate.local",
      displayName: "Prof. Meera",
      role: "TEACHER",
      status: "ACTIVE",
      passwordHash: teacherHash,
      mustChangePassword: false,
      lastLoginAt: null,
    });
    authStore.seedUser({
      id: studentId,
      email: "student8@slate.local",
      displayName: "Aarav Student",
      role: "STUDENT",
      status: "ACTIVE",
      passwordHash: studentHash,
      mustChangePassword: false,
      lastLoginAt: null,
    });
    authStore.seedUser({
      id: outsiderId,
      email: "outsider8@slate.local",
      displayName: "Outsider Student",
      role: "STUDENT",
      status: "ACTIVE",
      passwordHash: studentHash,
      mustChangePassword: false,
      lastLoginAt: null,
    });

    const courseId = "00000000-0000-4000-8000-000000000101";
    const semesterId = "00000000-0000-4000-8000-000000000201";
    subjectId = "00000000-0000-4000-8000-000000000301";
    const now = new Date();

    academicsStore.courses.set(courseId, {
      id: courseId,
      code: "CS801",
      title: "Distributed Systems",
      description: "",
      isArchived: false,
      createdAt: now,
      updatedAt: now,
    });
    academicsStore.semesters.set(semesterId, {
      id: semesterId,
      courseId,
      code: "FALL26",
      name: "Fall 2026",
      startsAt: null,
      endsAt: null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    academicsStore.subjects.set(subjectId, {
      id: subjectId,
      semesterId,
      code: "CS801-A",
      title: "Consensus & Replication",
      description: "",
      isArchived: false,
      createdAt: now,
      updatedAt: now,
    });
    academicsStore.assignments.set("00000000-0000-4000-8000-000000000501", {
      id: "00000000-0000-4000-8000-000000000501",
      teacherId,
      subjectId,
      assignedById: adminId,
      createdAt: now,
    });
    academicsStore.enrollments.set("00000000-0000-4000-8000-000000000601", {
      id: "00000000-0000-4000-8000-000000000601",
      studentId,
      semesterId,
      subjectId,
      status: "ACTIVE",
      enrolledById: adminId,
      createdAt: now,
      updatedAt: now,
    });

    const config = parseAppConfig({
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://slate:slate@127.0.0.1:5432/slate",
      REDIS_URL: "redis://127.0.0.1:6379",
      SESSION_SECRET: "unit-test-secret-0123456789abcdef",
      STUDENT_AUDIO_PLAYBACK_ENABLED: studentAudioPlaybackEnabled ? "true" : "false",
    });

    const auditService = new AuditService(auditStore);
    const authService = new AuthService(authStore, auditService, {
      sessionSecret: config.sessionSecret,
      sessionIdleTtlMinutes: 480,
      sessionAbsoluteTtlHours: 24,
    });
    const academicsService = new AcademicsService(academicsStore, auditService);
    const healthService = new HealthService(new TestHealthProbe());
    const processingService = new ProcessingService(
      processingStore,
      queueClient,
      auditService,
      logger,
    );
    const lecturesService = new LecturesService(
      lecturesStore,
      storage,
      new StubAudioInspector(storage),
      auditService,
      {
        maxAudioUploadBytes: config.maxAudioUploadBytes,
        maxAudioDurationSeconds: config.maxAudioDurationSeconds,
        studentAudioPlaybackEnabled: config.studentAudioPlaybackEnabled,
      },
      processingService,
    );
    const transcriptService = new TranscriptService(transcriptStore, auditService);
    const notesService = new NotesService(notesStore, auditService, processingService);

    app = createApp({
      config,
      logger,
      authService,
      healthService,
      auditService,
      academicsService,
      lecturesService,
      processingService,
      transcriptService,
      notesService,
      enableRequestLogging: false,
    });

    const loginTeacher = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "teacher8@slate.local", password: "TeacherPass123!" });
    teacherCookie = firstCookie(loginTeacher.headers["set-cookie"]);
    teacherCsrf = loginTeacher.body.data.csrfToken as string;

    const loginStudent = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "student8@slate.local", password: "StudentPass123!" });
    studentCookie = firstCookie(loginStudent.headers["set-cookie"]);

    const loginOutsider = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "outsider8@slate.local", password: "StudentPass123!" });
    outsiderCookie = firstCookie(loginOutsider.headers["set-cookie"]);

    const uploadInit = await request(app)
      .post("/api/v1/lectures/uploads")
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .send({
        subjectId,
        title: "Raft & Hinglish Consensus",
        description: "Leader election with student Q&A.",
        languageHint: "HINGLISH",
        filename: "raft.wav",
        mimeType: "audio/wav",
        sizeBytes: 172,
      });
    expect(uploadInit.status).toBe(201);
    const uploadId = uploadInit.body.data.uploadId as string;

    await request(app)
      .put(`/api/v1/lectures/uploads/${uploadId}/content`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .set("Content-Type", "audio/wav")
      .send(buildMinimalWavHeader(128));

    const completed = await request(app)
      .post(`/api/v1/lectures/uploads/${uploadId}/complete`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .send();
    lectureId = completed.body.data.id as string;

    const tv1 = transcriptStore.seedTranscript({
      lectureId,
      languageMode: "HINGLISH",
      speakers: [
        {
          providerLabel: "SPEAKER_00",
          displayLabel: "Prof. Meera",
          speakerKind: "TEACHER",
          isPrimaryTeacher: true,
        },
        {
          providerLabel: "SPEAKER_01",
          displayLabel: "Riya (Student)",
          speakerKind: "STUDENT",
        },
      ],
      segments: [
        { startMs: 0, endMs: 4000, text: "Aaj hum Raft consensus padhenge.", speakerIndex: 0 },
        {
          startMs: 4000,
          endMs: 8500,
          text: "क्या follower crash hone par term badhta hai?",
          speakerIndex: 1,
        },
      ],
    });
    const nv1 = notesStore.seedNotes({
      lectureId,
      transcriptVersionId: tv1.version.id,
      languageMode: "HINGLISH",
      content: {
        schemaVersion: 1,
        title: "Mock Lecture Notes: Raft & Hinglish Consensus",
        overview: "Covers Raft leader election and majority terms.",
        learningObjectives: ["Understand Raft election safety."],
        sections: [
          {
            heading: "Leader Election",
            summary: "Follower increments term on election timeout.",
            keyPoints: ["Higher term wins candidate votes."],
            definitions: [{ term: "Term", definition: "Monotonic logical clock in Raft." }],
            examples: ["Node A becomes leader on majority quorum."],
            sourceSegmentIds: [tv1.segments[0]!.id],
          },
        ],
        importantTerms: [{ term: "Quorum", explanation: "Majority nodes agreeing." }],
        recap: ["Followers start elections on timeout."],
        questionsForRevision: ["Why must terms increase monotonically?"],
      },
    });

    // Advance processing to REVIEW_REQUIRED & set activeTranscript/activeNotes IDs cleanly
    const stored = lecturesStore.lectures.get(lectureId)!;
    lecturesStore.lectures.set(lectureId, {
      ...stored,
      activeTranscriptVersionId: tv1.version.id,
      activeNotesVersionId: nv1.version.id,
      summary: {
        ...stored.summary,
        processingStatus: "REVIEW_REQUIRED",
      },
    });
  }

  beforeEach(async () => {
    await setupHarness(false);
  });

  it("blocks publishing without REVIEW_REQUIRED/transcript, publishes explicitly, allows preview/exports, and immediately revokes access on unpublish", async () => {
    // Student cannot preview or access unpublished lecture
    const studentPrePub = await request(app)
      .get(`/api/v1/lectures/${lectureId}`)
      .set("Cookie", studentCookie);
    expect(studentPrePub.status).toBe(403);

    const studentPreview = await request(app)
      .get(`/api/v1/lectures/${lectureId}/preview`)
      .set("Cookie", studentCookie);
    expect(studentPreview.status).toBe(403);

    // If processing is still QUEUED, publish returns 409 CONFLICT
    const stored = lecturesStore.lectures.get(lectureId)!;
    lecturesStore.lectures.set(lectureId, {
      ...stored,
      summary: { ...stored.summary, processingStatus: "QUEUED" },
    });
    const earlyPublish = await request(app)
      .post(`/api/v1/lectures/${lectureId}/publish`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf);
    expect(earlyPublish.status).toBe(409);

    lecturesStore.lectures.set(lectureId, {
      ...stored,
      summary: { ...stored.summary, processingStatus: "REVIEW_REQUIRED" },
    });

    // Teacher previews before publishing
    const previewRes = await request(app)
      .get(`/api/v1/lectures/${lectureId}/preview`)
      .set("Cookie", teacherCookie);
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.lecture.permissions.canEditContent).toBe(false);
    expect(previewRes.body.data.transcript.segments).toHaveLength(2);
    expect(previewRes.body.data.notes.content.title).toContain("Mock Lecture Notes");

    // Student cannot publish
    const studentPubRes = await request(app)
      .post(`/api/v1/lectures/${lectureId}/publish`)
      .set("Cookie", studentCookie);
    expect(studentPubRes.status).toBe(403);

    // Teacher explicitly publishes -> COMPLETED + PUBLISHED
    const publishRes = await request(app)
      .post(`/api/v1/lectures/${lectureId}/publish`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf);
    expect(publishRes.status).toBe(200);
    const published = publishRes.body.data as LectureDetailDto;
    expect(published.publicationStatus).toBe("PUBLISHED");
    expect(published.processingStatus).toBe("COMPLETED");
    expect(published.publishedAt).toBeTruthy();

    // Enrolled student now views detail, transcript, notes, AND exports! Unenrolled outsider still gets 403!
    const outsiderRes = await request(app)
      .get(`/api/v1/lectures/${lectureId}`)
      .set("Cookie", outsiderCookie);
    expect(outsiderRes.status).toBe(403);

    const studentDetail = await request(app)
      .get(`/api/v1/lectures/${lectureId}`)
      .set("Cookie", studentCookie);
    expect(studentDetail.status).toBe(200);
    expect(studentDetail.body.data.permissions.canStreamAudio).toBe(false);

    // Student exports: txt, docx, pdf for transcript + md, pdf, docx for notes
    const txtRes = await request(app)
      .get(`/api/v1/lectures/${lectureId}/exports/transcript?format=txt`)
      .set("Cookie", studentCookie);
    expect(txtRes.status).toBe(200);
    expect(txtRes.headers["content-disposition"]).toContain("attachment;");
    expect(txtRes.text).toContain("Aaj hum Raft consensus padhenge.");

    const docxRes = await request(app)
      .get(`/api/v1/lectures/${lectureId}/exports/transcript?format=docx`)
      .set("Cookie", studentCookie)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(docxRes.status).toBe(200);
    expect((docxRes.body as Buffer).subarray(0, 2).toString("ascii")).toBe("PK");

    const pdfRes = await request(app)
      .get(`/api/v1/lectures/${lectureId}/exports/notes?format=pdf`)
      .set("Cookie", studentCookie)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdfRes.status).toBe(200);
    expect((pdfRes.body as Buffer).subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const mdRes = await request(app)
      .get(`/api/v1/lectures/${lectureId}/exports/notes?format=md`)
      .set("Cookie", studentCookie);
    expect(mdRes.status).toBe(200);
    expect(mdRes.text).toContain("# Mock Lecture Notes");

    // Audio playback blocked for students when STUDENT_AUDIO_PLAYBACK_ENABLED=false
    const studentAudioBlocked = await request(app)
      .get(`/api/v1/lectures/${lectureId}/audio`)
      .set("Cookie", studentCookie);
    expect(studentAudioBlocked.status).toBe(403);

    // Teacher CAN stream HTTP 206 byte range!
    const teacherAudioRange = await request(app)
      .get(`/api/v1/lectures/${lectureId}/audio`)
      .set("Cookie", teacherCookie)
      .set("Range", "bytes=0-15");
    expect(teacherAudioRange.status).toBe(206);
    expect(teacherAudioRange.headers["content-range"]).toBe("bytes 0-15/172");
    expect(Number(teacherAudioRange.headers["content-length"])).toBe(16);

    // Unpublish immediately revokes ALL student access
    const unpublishRes = await request(app)
      .post(`/api/v1/lectures/${lectureId}/unpublish`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf);
    expect(unpublishRes.status).toBe(200);
    expect(unpublishRes.body.data.publicationStatus).toBe("UNPUBLISHED");

    const revokedDetail = await request(app)
      .get(`/api/v1/lectures/${lectureId}`)
      .set("Cookie", studentCookie);
    expect(revokedDetail.status).toBe(403);

    const revokedExport = await request(app)
      .get(`/api/v1/lectures/${lectureId}/exports/notes?format=pdf`)
      .set("Cookie", studentCookie);
    expect(revokedExport.status).toBe(403);
  });

  it("allows student HTTP 206 audio playback when institution enables studentAudioPlaybackEnabled", async () => {
    await setupHarness(true);
    await request(app)
      .post(`/api/v1/lectures/${lectureId}/publish`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf);

    const studentRange = await request(app)
      .get(`/api/v1/lectures/${lectureId}/audio`)
      .set("Cookie", studentCookie)
      .set("Range", "bytes=0-31");
    expect(studentRange.status).toBe(206);
    expect(studentRange.headers["content-range"]).toBe("bytes 0-31/172");
  });
});
