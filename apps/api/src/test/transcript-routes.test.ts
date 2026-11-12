import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { parseAppConfig } from "@slate/config";
import type { LectureDetailDto, TranscriptDetailDto } from "@slate/contracts";
import { createApp } from "../app.js";
import { createLogger } from "../lib/logger.js";
import { AcademicsService } from "../services/academics-service.js";
import { AuditService } from "../services/audit-service.js";
import { AuthService } from "../services/auth-service.js";
import { HealthService } from "../services/health-service.js";
import { LecturesService } from "../services/lectures-service.js";
import { ProcessingService } from "../services/processing-service.js";
import { TranscriptService } from "../services/transcript-service.js";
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

describe("Milestone 6 transcript workspace, speaker management & optimistic concurrency routes", () => {
  let app: Express;
  let transcriptStore: InMemoryTranscriptStore;
  let lecturesStore: TestLecturesStore;
  let auditStore: TestAuditStore;

  const subjectId = "00000000-0000-4000-8000-000000000401";
  const otherSubjectId = "00000000-0000-4000-8000-000000000402";
  let lectureId: string;
  let seededV1: TranscriptDetailDto;

  let teacherCookie = "";
  let teacherCsrf = "";
  let otherTeacherCookie = "";
  let otherTeacherCsrf = "";
  let studentCookie = "";
  let studentCsrf = "";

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
    const processingStore = new InMemoryProcessingStore(lecturesStore);
    const processingQueue = new InMemoryProcessingQueueClient();
    const storage = new InMemoryStorageAdapter();
    const inspector = new StubAudioInspector(storage);
    transcriptStore = new InMemoryTranscriptStore(processingStore);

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
      id: "00000000-0000-4000-8000-000000000003",
      email: "other-teacher@slate.local",
      displayName: "Prof. Vikram",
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
    academicsStore.subjects.set(otherSubjectId, {
      id: otherSubjectId,
      semesterId,
      code: "CS301-B",
      title: "Databases",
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
    academicsStore.assignments.set("00000000-0000-4000-8000-000000000502", {
      id: "00000000-0000-4000-8000-000000000502",
      teacherId: "00000000-0000-4000-8000-000000000003",
      subjectId: otherSubjectId,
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
      enableRequestLogging: false,
    });

    ({ cookie: teacherCookie, csrf: teacherCsrf } = await loginAs(
      "teacher@slate.local",
      "ValidPassword-2026!",
    ));
    ({ cookie: otherTeacherCookie, csrf: otherTeacherCsrf } = await loginAs(
      "other-teacher@slate.local",
      "ValidPassword-2026!",
    ));
    ({ cookie: studentCookie, csrf: studentCsrf } = await loginAs(
      "student@slate.local",
      "ValidPassword-2026!",
    ));

    const wav = buildMinimalWavHeader(32);
    const createSessionRes = await request(app)
      .post("/api/v1/lectures/uploads")
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .send({
        subjectId,
        title: "Raft & Paxos",
        languageHint: "HINGLISH",
        filename: "raft.wav",
        mimeType: "audio/wav",
        sizeBytes: wav.byteLength,
      });
    expect(createSessionRes.status).toBe(201);

    const uploadRes = await request(app)
      .put(createSessionRes.body.data.uploadPath as string)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .set("Content-Type", "audio/wav")
      .send(wav);
    expect(uploadRes.status).toBe(200);

    const completeRes = await request(app)
      .post(createSessionRes.body.data.completePath as string)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .send({});
    expect(completeRes.status).toBe(201);
    const lecture = completeRes.body.data as LectureDetailDto;
    lectureId = lecture.id;

    seededV1 = transcriptStore.seedTranscript({
      lectureId,
      languageMode: "HINGLISH",
      languageDetected: ["en", "hi"],
      speakers: [
        {
          providerLabel: "SPEAKER_00",
          displayLabel: "Prof. Meera",
          speakerKind: "TEACHER",
          isPrimaryTeacher: true,
        },
        {
          providerLabel: "SPEAKER_01",
          displayLabel: "Speaker 2",
          speakerKind: "UNKNOWN",
          isPrimaryTeacher: false,
        },
      ],
      segments: [
        {
          startMs: 0,
          endMs: 4200,
          text: "Aaj hum consensus protocol padhenge.",
          languageCode: "hi-en",
          speakerIndex: 0,
          confidence: 0.94,
        },
        {
          startMs: 4300,
          endMs: 7900,
          text: "Ma'am, leader election mein split vote kaise resolve hota hai?",
          languageCode: "hi-en",
          speakerIndex: 1,
          confidence: 0.89,
        },
      ],
    });
  });

  it("enforces student publication gate and blocks historical version browsing for students", async () => {
    const blockedStudent = await request(app)
      .get(`/api/v1/lectures/${lectureId}/transcript`)
      .set("Cookie", studentCookie);
    expect(blockedStudent.status).toBe(403);

    const blockedOtherTeacher = await request(app)
      .get(`/api/v1/lectures/${lectureId}/transcript`)
      .set("Cookie", otherTeacherCookie);
    expect(blockedOtherTeacher.status).toBe(403);

    const teacherGet = await request(app)
      .get(`/api/v1/lectures/${lectureId}/transcript`)
      .set("Cookie", teacherCookie);
    expect(teacherGet.status).toBe(200);
    expect(teacherGet.body.data.version.versionNumber).toBe(1);
    expect(teacherGet.body.data.segments).toHaveLength(2);

    // Publish lecture in store and test student transcript visibility + version isolation
    lecturesStore.lectures.get(lectureId)!.summary.processingStatus = "COMPLETED";
    lecturesStore.lectures.get(lectureId)!.summary.publicationStatus = "PUBLISHED";

    const publishedStudentGet = await request(app)
      .get(`/api/v1/lectures/${lectureId}/transcript`)
      .set("Cookie", studentCookie);
    expect(publishedStudentGet.status).toBe(200);
    expect(publishedStudentGet.body.data.version.id).toBe(seededV1.version.id);

    const studentVersions = await request(app)
      .get(`/api/v1/lectures/${lectureId}/transcript/versions`)
      .set("Cookie", studentCookie);
    expect(studentVersions.status).toBe(403);

    // Update transcript to create v2, then check student cannot inspect historical v1
    const speaker2 = seededV1.speakers[1]!;
    const renameRes = await request(app)
      .patch(`/api/v1/lectures/${lectureId}/transcript/speakers/${speaker2.id}`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .send({
        ifMatchVersion: 1,
        displayLabel: "Student Questioner",
        speakerKind: "STUDENT",
      });
    expect(renameRes.status).toBe(200);
    expect(renameRes.body.data.version.versionNumber).toBe(2);

    const studentOldVersion = await request(app)
      .get(`/api/v1/lectures/${lectureId}/transcript?versionId=${seededV1.version.id}`)
      .set("Cookie", studentCookie);
    expect(studentOldVersion.status).toBe(403);

    const teacherOldVersion = await request(app)
      .get(`/api/v1/lectures/${lectureId}/transcript?versionId=${seededV1.version.id}`)
      .set("Cookie", teacherCookie);
    expect(teacherOldVersion.status).toBe(200);
    expect(teacherOldVersion.body.data.version.status).toBe("SUPERSEDED");
  });

  it("creates immutable versions for speaker/segment edits, preserves edited flags, and rejects stale writes with 409 VERSION_CONFLICT", async () => {
    const speaker2 = seededV1.speakers[1]!;
    const seg1 = seededV1.segments[0]!;
    const seg2 = seededV1.segments[1]!;

    // Batch edit via POST /versions -> creates v2 TEACHER_EDIT
    const v2Res = await request(app)
      .post(`/api/v1/lectures/${lectureId}/transcript/versions`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .send({
        baseVersionId: seededV1.version.id,
        makeCurrent: true,
        segments: [
          {
            segmentId: seg1.id,
            startMs: seg1.startMs,
            endMs: seg1.endMs,
            text: "Aaj hum Raft consensus protocol padhenge.",
            speakerId: seg1.speakerId,
            languageCode: "hi-en",
          },
          {
            segmentId: seg2.id,
            startMs: seg2.startMs,
            endMs: seg2.endMs,
            text: seg2.text,
            speakerId: seg2.speakerId,
            languageCode: seg2.languageCode,
          },
        ],
      });
    expect(v2Res.status).toBe(201);
    const v2 = v2Res.body.data as TranscriptDetailDto;
    expect(v2.version.versionNumber).toBe(2);
    expect(v2.version.source).toBe("TEACHER_EDIT");
    expect(v2.version.status).toBe("CURRENT");
    expect(v2.segments[0]!.isEdited).toBe(true);
    expect(v2.segments[1]!.isEdited).toBe(false);

    // Stale POST /versions against superseded v1 must return 409 VERSION_CONFLICT
    const stalePost = await request(app)
      .post(`/api/v1/lectures/${lectureId}/transcript/versions`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .send({
        baseVersionId: seededV1.version.id,
        makeCurrent: true,
        segments: [
          {
            segmentId: seg1.id,
            startMs: seg1.startMs,
            endMs: seg1.endMs,
            text: "Stale overwrite attempt",
            speakerId: seg1.speakerId,
          },
        ],
      });
    expect(stalePost.status).toBe(409);
    expect(stalePost.body.error.code).toBe("VERSION_CONFLICT");

    // Stale PATCH /segments against v1 must return 409 VERSION_CONFLICT
    const staleSegPatch = await request(app)
      .patch(`/api/v1/lectures/${lectureId}/transcript/segments/${v2.segments[1]!.id}`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .send({
        ifMatchVersion: 1,
        text: "Should conflict",
      });
    expect(staleSegPatch.status).toBe(409);
    expect(staleSegPatch.body.error.code).toBe("VERSION_CONFLICT");

    // Fresh PATCH /segments against v2 -> creates v3
    const v3Res = await request(app)
      .patch(`/api/v1/lectures/${lectureId}/transcript/segments/${v2.segments[1]!.id}`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .send({
        ifMatchVersion: 2,
        text: "Ma'am, Raft leader election mein split vote kaise resolve hota hai?",
      });
    expect(v3Res.status).toBe(200);
    expect(v3Res.body.data.version.versionNumber).toBe(3);
    expect(v3Res.body.data.segments[0]!.isEdited).toBe(true);
    expect(v3Res.body.data.segments[1]!.isEdited).toBe(true);

    // Stale PATCH /speakers against v1 -> 409 VERSION_CONFLICT; fresh v3 -> v4
    const staleSpeaker = await request(app)
      .patch(`/api/v1/lectures/${lectureId}/transcript/speakers/${speaker2.id}`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .send({ ifMatchVersion: 1, displayLabel: "Old Tab" });
    expect(staleSpeaker.status).toBe(409);

    const v3Speaker2 = (v3Res.body.data as TranscriptDetailDto).speakers.find(
      (s) => s.providerLabel === "SPEAKER_01",
    )!;
    const v4Res = await request(app)
      .patch(`/api/v1/lectures/${lectureId}/transcript/speakers/${v3Speaker2.id}`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf)
      .send({
        ifMatchVersion: 3,
        displayLabel: "Rohan (Student)",
        speakerKind: "STUDENT",
      });
    expect(v4Res.status).toBe(200);
    const v4 = v4Res.body.data as TranscriptDetailDto;
    expect(v4.version.versionNumber).toBe(4);
    expect(v4.speakers.find((s) => s.id === v4.segments[1]!.speakerId)?.displayLabel).toBe(
      "Rohan (Student)",
    );

    const versionsRes = await request(app)
      .get(`/api/v1/lectures/${lectureId}/transcript/versions`)
      .set("Cookie", teacherCookie);
    expect(versionsRes.status).toBe(200);
    expect(versionsRes.body.data.items).toHaveLength(4);
    expect(
      versionsRes.body.data.items.filter((v: { status: string }) => v.status === "CURRENT"),
    ).toHaveLength(1);

    // Ensure unauthorized teacher/student mutations are rejected
    const unauthPatch = await request(app)
      .patch(`/api/v1/lectures/${lectureId}/transcript/segments/${v4.segments[0]!.id}`)
      .set("Cookie", otherTeacherCookie)
      .set("X-CSRF-Token", otherTeacherCsrf)
      .send({ ifMatchVersion: 4, text: "Hacked" });
    expect(unauthPatch.status).toBe(403);

    const studentPost = await request(app)
      .post(`/api/v1/lectures/${lectureId}/transcript/versions`)
      .set("Cookie", studentCookie)
      .set("X-CSRF-Token", studentCsrf)
      .send({ baseVersionId: v4.version.id, makeCurrent: true });
    expect(studentPost.status).toBe(403);

    expect(auditStore.events.some((e) => e.action === "TRANSCRIPT_VERSION_CREATED")).toBe(true);
    expect(auditStore.events.some((e) => e.action === "TRANSCRIPT_SEGMENT_UPDATED")).toBe(true);
    expect(auditStore.events.some((e) => e.action === "TRANSCRIPT_SPEAKER_UPDATED")).toBe(true);
  });
});
