import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { parseAppConfig } from "@slate/config";
import type { LectureDetailDto, NotesDetailDto, TranscriptDetailDto } from "@slate/contracts";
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

function buildMinimalWavHeader(bodyBytes = 32): Buffer {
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

describe("Milestone 7 structured notes routes, generation overwrite protection & optimistic concurrency", () => {
  let app: Express;
  let lecturesStore: TestLecturesStore;
  let processingStore: InMemoryProcessingStore;
  let processingQueue: InMemoryProcessingQueueClient;
  let transcriptStore: InMemoryTranscriptStore;
  let notesStore: InMemoryNotesStore;
  let auditStore: TestAuditStore;

  const subjectId = "00000000-0000-4000-8000-000000000401";
  let lectureId = "";
  let transcriptV1: TranscriptDetailDto;
  let notesV1: NotesDetailDto;

  let teacherCookie = "";
  let teacherCsrf = "";
  let studentCookie = "";

  async function loginAs(
    email: string,
    password: string,
  ): Promise<{ cookie: string; csrf: string }> {
    const res = await request(app).post("/api/v1/auth/login").send({ email, password });
    expect(res.status).toBe(200);
    return {
      cookie: firstCookie(res.headers["set-cookie"]),
      csrf: res.body.data.csrfToken as string,
    };
  }

  beforeEach(async () => {
    const config = parseAppConfig({
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://slate:slate@127.0.0.1:5432/slate",
      REDIS_URL: "redis://127.0.0.1:6379",
      SESSION_SECRET: "unit-test-session-secret-min-32-chars-ok",
      COOKIE_SECURE: "false",
    });

    const logger = createLogger("silent");
    const authStore = new TestAuthStore();
    auditStore = new TestAuditStore();
    const academicsStore = new TestAcademicsStore(authStore);
    lecturesStore = new TestLecturesStore(authStore, academicsStore);
    processingStore = new InMemoryProcessingStore(lecturesStore);
    processingQueue = new InMemoryProcessingQueueClient();
    const storage = new InMemoryStorageAdapter();
    const inspector = new StubAudioInspector(storage);
    transcriptStore = new InMemoryTranscriptStore(processingStore);
    notesStore = new InMemoryNotesStore(processingStore, transcriptStore);

    const pwHash = await argon2.hash("ValidPassword-2026!", { type: argon2.argon2id });
    authStore.seedUser({
      id: "00000000-0000-4000-8000-000000000001",
      email: "admin@slate.local",
      displayName: "Admin",
      passwordHash: pwHash,
      role: "ADMIN",
      status: "ACTIVE",
      mustChangePassword: false,
      lastLoginAt: null,
    });
    authStore.seedUser({
      id: "00000000-0000-4000-8000-000000000002",
      email: "teacher@slate.local",
      displayName: "Prof. Meera",
      passwordHash: pwHash,
      role: "TEACHER",
      status: "ACTIVE",
      mustChangePassword: false,
      lastLoginAt: null,
    });
    authStore.seedUser({
      id: "00000000-0000-4000-8000-000000000004",
      email: "student@slate.local",
      displayName: "Asha Student",
      passwordHash: pwHash,
      role: "STUDENT",
      status: "ACTIVE",
      mustChangePassword: false,
      lastLoginAt: null,
    });

    const courseId = "00000000-0000-4000-8000-000000000101";
    const semesterId = "00000000-0000-4000-8000-000000000201";
    const now = new Date();
    academicsStore.courses.set(courseId, {
      id: courseId,
      code: "CS301",
      title: "Distributed Systems",
      description: "",
      isArchived: false,
      createdAt: now,
      updatedAt: now,
    });
    academicsStore.semesters.set(semesterId, {
      id: semesterId,
      courseId,
      code: "2026-AUT",
      name: "Autumn 2026",
      startsAt: null,
      endsAt: null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    academicsStore.subjects.set(subjectId, {
      id: subjectId,
      semesterId,
      code: "CS301-A",
      title: "Consensus",
      description: "",
      isArchived: false,
      createdAt: now,
      updatedAt: now,
    });
    academicsStore.assignments.set("00000000-0000-4000-8000-000000000501", {
      id: "00000000-0000-4000-8000-000000000501",
      teacherId: "00000000-0000-4000-8000-000000000002",
      subjectId,
      assignedById: "00000000-0000-4000-8000-000000000001",
      createdAt: now,
    });
    academicsStore.enrollments.set("00000000-0000-4000-8000-000000000601", {
      id: "00000000-0000-4000-8000-000000000601",
      studentId: "00000000-0000-4000-8000-000000000004",
      semesterId,
      subjectId,
      status: "ACTIVE",
      enrolledById: "00000000-0000-4000-8000-000000000001",
      createdAt: now,
      updatedAt: now,
    });

    const auditService = new AuditService(auditStore);
    const processingService = new ProcessingService(
      processingStore,
      processingQueue,
      auditService,
      logger,
    );
    const transcriptService = new TranscriptService(transcriptStore, auditService);
    const notesService = new NotesService(notesStore, auditService, processingService);

    app = createApp({
      config,
      logger,
      authService: new AuthService(authStore, auditService, {
        sessionSecret: config.sessionSecret,
        sessionIdleTtlMinutes: 480,
        sessionAbsoluteTtlHours: 24,
      }),
      auditService,
      healthService: new HealthService(new TestHealthProbe()),
      academicsService: new AcademicsService(academicsStore, auditService),
      lecturesService: new LecturesService(
        lecturesStore,
        storage,
        inspector,
        auditService,
        {
          maxAudioUploadBytes: 1024 * 1024,
          maxAudioDurationSeconds: 7200,
          studentAudioPlaybackEnabled: false,
        },
        processingService,
      ),
      processingService,
      transcriptService,
      notesService,
      enableRequestLogging: false,
    });

    ({ cookie: teacherCookie, csrf: teacherCsrf } = await loginAs(
      "teacher@slate.local",
      "ValidPassword-2026!",
    ));
    ({ cookie: studentCookie } = await loginAs("student@slate.local", "ValidPassword-2026!"));

    const wav = buildMinimalWavHeader(32);
    const init = await request(app)
      .post("/api/v1/lectures/uploads")
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .send({
        subjectId,
        title: "Raft Leader Election",
        languageHint: "HINGLISH",
        filename: "raft.wav",
        mimeType: "audio/wav",
        sizeBytes: wav.byteLength,
      });
    await request(app)
      .put(init.body.data.uploadPath as string)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .set("Content-Type", "audio/wav")
      .send(wav);
    const complete = await request(app)
      .post(init.body.data.completePath as string)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .send({});
    lectureId = (complete.body.data as LectureDetailDto).id;

    // Transition initial processing run to REVIEW_REQUIRED
    await processingStore.cancelActiveProcessingRun({
      lectureId,
      cancelledByUserId: "00000000-0000-4000-8000-000000000002",
    });
    lecturesStore.lectures.get(lectureId)!.summary.processingStatus = "REVIEW_REQUIRED";

    transcriptV1 = transcriptStore.seedTranscript({
      lectureId,
      languageMode: "HINGLISH",
      speakers: [{ displayLabel: "Prof. Meera", speakerKind: "TEACHER", isPrimaryTeacher: true }],
      segments: [
        {
          startMs: 0,
          endMs: 3000,
          text: "Aaj hum Raft leader election discuss karenge.",
          speakerIndex: 0,
        },
      ],
    });

    notesV1 = notesStore.seedNotes({
      lectureId,
      transcriptVersionId: transcriptV1.version.id,
      transcriptVersionNumber: 1,
      languageMode: "HINGLISH",
      content: {
        schemaVersion: 1,
        title: "Raft Leader Election",
        overview: "Explained Raft terms and heartbeat timeouts.",
        learningObjectives: ["Explain term numbers"],
        sections: [
          {
            heading: "Randomized Election Timeouts",
            summary: "Nodes become candidates after election timeout expires.",
            keyPoints: ["Majority quorum wins"],
            definitions: [{ term: "Term", definition: "Monotonic logical clock in Raft." }],
            examples: [],
            sourceSegmentIds: [transcriptV1.segments[0]!.id],
          },
        ],
        importantTerms: [{ term: "Quorum", explanation: "Strict majority (N/2 + 1)." }],
        recap: ["Randomized timeouts avoid split votes."],
        questionsForRevision: ["What triggers a new term?"],
      },
    });
  });

  it("enforces student visibility gates, optimistic concurrency 409 VERSION_CONFLICT, and teacher-edit overwrite protection", async () => {
    // Student cannot view DRAFT notes
    expect(
      (await request(app).get(`/api/v1/lectures/${lectureId}/notes`).set("Cookie", studentCookie))
        .status,
    ).toBe(403);

    // Teacher creates v2 via POST /notes/versions -> preserves transcriptVersionId provenance
    const v2Res = await request(app)
      .post(`/api/v1/lectures/${lectureId}/notes/versions`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .send({
        baseVersionId: notesV1.version.id,
        makeCurrent: true,
        content: {
          ...notesV1.content,
          overview: "Explained Raft terms, split votes, and randomized heartbeat timeouts.",
        },
      });
    expect(v2Res.status).toBe(201);
    const v2 = v2Res.body.data as NotesDetailDto;
    expect(v2.version.versionNumber).toBe(2);
    expect(v2.version.source).toBe("TEACHER_EDIT");
    expect(v2.version.transcriptVersionId).toBe(transcriptV1.version.id);
    expect(v2.renderedMarkdown).toContain("split votes");

    // Stale PATCH /notes with ifMatchVersion: 1 -> 409 VERSION_CONFLICT
    const stalePatch = await request(app)
      .patch(`/api/v1/lectures/${lectureId}/notes`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .send({
        ifMatchVersion: 1,
        content: notesV1.content,
      });
    expect(stalePatch.status).toBe(409);
    expect(stalePatch.body.error.code).toBe("VERSION_CONFLICT");

    // Regenerating over TEACHER_EDIT notes WITHOUT confirmOverwriteEdited must fail 409 CONFLICT
    const blockedRegen = await request(app)
      .post(`/api/v1/lectures/${lectureId}/notes/generate`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .send({ targetLanguageMode: "ENGLISH", confirmOverwriteEdited: false });
    expect(blockedRegen.status).toBe(409);
    expect(blockedRegen.body.error.code).toBe("CONFLICT");

    // With explicit confirmOverwriteEdited=true -> enqueues 202 REPROCESS_NOTES job
    const confirmedRegen = await request(app)
      .post(`/api/v1/lectures/${lectureId}/notes/generate`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .send({ targetLanguageMode: "ENGLISH", confirmOverwriteEdited: true });
    expect(confirmedRegen.status).toBe(202);
    expect(confirmedRegen.body.data.latestRun.triggerType).toBe("REPROCESS_NOTES");
    expect(auditStore.events.some((e) => e.action === "LECTURE_NOTES_GENERATION_REQUESTED")).toBe(
      true,
    );

    // Publish lecture -> student reads current v2 notes, cannot read historical v1
    lecturesStore.lectures.get(lectureId)!.summary.processingStatus = "COMPLETED";
    lecturesStore.lectures.get(lectureId)!.summary.publicationStatus = "PUBLISHED";

    const studentNotes = await request(app)
      .get(`/api/v1/lectures/${lectureId}/notes`)
      .set("Cookie", studentCookie);
    expect(studentNotes.status).toBe(200);
    expect(studentNotes.body.data.version.id).toBe(v2.version.id);

    const studentOld = await request(app)
      .get(`/api/v1/lectures/${lectureId}/notes?versionId=${notesV1.version.id}`)
      .set("Cookie", studentCookie);
    expect(studentOld.status).toBe(403);
  });
});
