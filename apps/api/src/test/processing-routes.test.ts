import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { parseAppConfig } from "@slate/config";
import { createApp } from "../app.js";
import { createLogger } from "../lib/logger.js";
import { AcademicsService } from "../services/academics-service.js";
import { AuditService } from "../services/audit-service.js";
import { AuthService } from "../services/auth-service.js";
import { HealthService } from "../services/health-service.js";
import { LecturesService } from "../services/lectures-service.js";
import { ProcessingService } from "../services/processing-service.js";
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

describe("Processing queue, outbox, cancel/retry, SSE, and admin jobs routes", () => {
  let app: Express;
  let lecturesStore: TestLecturesStore;
  let processingQueue: InMemoryProcessingQueueClient;
  let auditStore: TestAuditStore;

  const subjectId = "00000000-0000-4000-8000-000000000301";
  const otherSubjectId = "00000000-0000-4000-8000-000000000302";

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
    processingQueue = new InMemoryProcessingQueueClient();
    const storage = new InMemoryStorageAdapter();
    const inspector = new StubAudioInspector(storage);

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
      displayName: "Teacher A",
      passwordHash: pwHash,
      role: "TEACHER",
      status: "ACTIVE",
      mustChangePassword: false,
      lastLoginAt: null,
    });
    authStore.seedUser({
      id: "00000000-0000-4000-8000-000000000004",
      email: "otherteacher@slate.local",
      displayName: "Teacher B",
      passwordHash: pwHash,
      role: "TEACHER",
      status: "ACTIVE",
      mustChangePassword: false,
      lastLoginAt: null,
    });
    authStore.seedUser({
      id: "00000000-0000-4000-8000-000000000003",
      email: "student@slate.local",
      displayName: "Student A",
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
      code: "CS201",
      title: "Systems",
      description: "",
      isArchived: false,
      createdAt: now,
      updatedAt: now,
    });
    academicsStore.semesters.set(semesterId, {
      id: semesterId,
      courseId,
      code: "2026-FALL",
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
      code: "OS201",
      title: "Operating Systems",
      description: "",
      isArchived: false,
      createdAt: now,
      updatedAt: now,
    });
    academicsStore.subjects.set(otherSubjectId, {
      id: otherSubjectId,
      semesterId,
      code: "DB201",
      title: "Databases",
      description: "",
      isArchived: false,
      createdAt: now,
      updatedAt: now,
    });
    academicsStore.assignments.set("00000000-0000-4000-8000-000000000401", {
      id: "00000000-0000-4000-8000-000000000401",
      teacherId: "00000000-0000-4000-8000-000000000002",
      subjectId,
      assignedById: "00000000-0000-4000-8000-000000000001",
      createdAt: now,
    });
    academicsStore.assignments.set("00000000-0000-4000-8000-000000000402", {
      id: "00000000-0000-4000-8000-000000000402",
      teacherId: "00000000-0000-4000-8000-000000000004",
      subjectId: otherSubjectId,
      assignedById: "00000000-0000-4000-8000-000000000001",
      createdAt: now,
    });
    academicsStore.enrollments.set("00000000-0000-4000-8000-000000000501", {
      id: "00000000-0000-4000-8000-000000000501",
      studentId: "00000000-0000-4000-8000-000000000003",
      semesterId,
      subjectId,
      status: "ACTIVE",
      enrolledById: "00000000-0000-4000-8000-000000000001",
      createdAt: now,
      updatedAt: now,
    });

    const auditService = new AuditService(auditStore);
    const academicsService = new AcademicsService(academicsStore, auditService);
    const processingService = new ProcessingService(
      processingStore,
      processingQueue,
      auditService,
      logger,
    );
    const lecturesService = new LecturesService(
      lecturesStore,
      storage,
      inspector,
      auditService,
      {
        maxAudioUploadBytes: config.maxAudioUploadBytes,
        maxAudioDurationSeconds: config.maxAudioDurationSeconds,
        studentAudioPlaybackEnabled: config.studentAudioPlaybackEnabled,
      },
      processingService,
    );
    const authService = new AuthService(authStore, auditService, {
      sessionSecret: config.sessionSecret,
      sessionIdleTtlMinutes: config.sessionIdleTtlMinutes,
      sessionAbsoluteTtlHours: config.sessionAbsoluteTtlHours,
    });

    app = createApp({
      config,
      logger,
      authService,
      auditService,
      healthService: new HealthService(new TestHealthProbe()),
      academicsService,
      lecturesService,
      processingService,
      enableRequestLogging: false,
    });
  });

  async function loginAs(email: string) {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ email, password: "ValidPassword-2026!" });
    expect(res.status).toBe(200);
    return {
      cookie: firstCookie(res.headers["set-cookie"]),
      csrf: res.body.data.csrfToken as string,
    };
  }

  async function createUploadedLecture(cookie: string, csrf: string): Promise<string> {
    const wav = buildMinimalWavHeader(64);
    const init = await request(app)
      .post("/api/v1/lectures/uploads")
      .set("Cookie", cookie)
      .set("X-CSRF-Token", csrf)
      .send({
        subjectId,
        title: "Virtual Memory Paging",
        languageHint: "HINGLISH",
        filename: "paging.wav",
        mimeType: "audio/wav",
        sizeBytes: wav.byteLength,
      });
    expect(init.status).toBe(201);

    await request(app)
      .put(init.body.data.uploadPath as string)
      .set("Cookie", cookie)
      .set("X-CSRF-Token", csrf)
      .set("Content-Type", "audio/wav")
      .send(wav);

    const complete = await request(app)
      .post(init.body.data.completePath as string)
      .set("Cookie", cookie)
      .set("X-CSRF-Token", csrf)
      .send({});
    expect(complete.status).toBe(201);
    return complete.body.data.id as string;
  }

  it("enqueues initial processing run atomically, rejects duplicate retry, supports cancel + retry, and enforces RBAC", async () => {
    const teacher = await loginAs("teacher@slate.local");
    const otherTeacher = await loginAs("otherteacher@slate.local");
    const student = await loginAs("student@slate.local");
    const admin = await loginAs("admin@slate.local");

    const lectureId = await createUploadedLecture(teacher.cookie, teacher.csrf);

    expect(processingQueue.enqueuedJobs).toHaveLength(1);
    const firstJob = processingQueue.enqueuedJobs[0]!;
    expect(firstJob.lectureId).toBe(lectureId);
    expect(lecturesStore.outboxEvents.get(firstJob.outboxEventId)?.status).toBe("PUBLISHED");

    // Scoped GET /processing
    const stateRes = await request(app)
      .get(`/api/v1/lectures/${lectureId}/processing`)
      .set("Cookie", teacher.cookie);
    expect(stateRes.status).toBe(200);
    expect(stateRes.body.data.processingStatus).toBe("QUEUED");
    expect(stateRes.body.data.runs).toHaveLength(1);
    expect(stateRes.body.data.latestRun.status).toBe("QUEUED");

    // Student cannot read draft lecture processing state or SSE stream
    const studentState = await request(app)
      .get(`/api/v1/lectures/${lectureId}/processing`)
      .set("Cookie", student.cookie);
    expect(studentState.status).toBe(403);

    const studentSse = await request(app)
      .get(`/api/v1/lectures/${lectureId}/events`)
      .set("Cookie", student.cookie);
    expect(studentSse.status).toBe(403);

    // Other unassigned teacher cannot read or cancel
    const otherCancel = await request(app)
      .post(`/api/v1/lectures/${lectureId}/processing/cancel`)
      .set("Cookie", otherTeacher.cookie)
      .set("X-CSRF-Token", otherTeacher.csrf)
      .send({});
    expect(otherCancel.status).toBe(403);

    // Duplicate retry while QUEUED returns 409 CONFLICT
    const dupRetry = await request(app)
      .post(`/api/v1/lectures/${lectureId}/retry`)
      .set("Cookie", teacher.cookie)
      .set("X-CSRF-Token", teacher.csrf)
      .send({});
    expect(dupRetry.status).toBe(409);

    // Cancel active run -> transitions to CANCELLED and removes queued BullMQ job
    const cancelRes = await request(app)
      .post(`/api/v1/lectures/${lectureId}/processing/cancel`)
      .set("Cookie", teacher.cookie)
      .set("X-CSRF-Token", teacher.csrf)
      .send({});
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.processingStatus).toBe("CANCELLED");
    expect(cancelRes.body.data.latestRun.status).toBe("CANCELLED");
    expect(processingQueue.removedRunIds).toContain(firstJob.runId);

    // Retrying CANCELLED lecture creates new run + outbox job (202)
    const retryRes = await request(app)
      .post(`/api/v1/lectures/${lectureId}/retry`)
      .set("Cookie", teacher.cookie)
      .set("X-CSRF-Token", teacher.csrf)
      .send({});
    expect(retryRes.status).toBe(202);
    expect(retryRes.body.data.processingStatus).toBe("QUEUED");
    expect(retryRes.body.data.runs).toHaveLength(2);
    expect(processingQueue.enqueuedJobs).toHaveLength(2);

    // Teacher blocked from /admin/jobs; Admin sees jobs and gets 409 retrying active job
    const teacherAdminJobs = await request(app)
      .get("/api/v1/admin/jobs")
      .set("Cookie", teacher.cookie);
    expect(teacherAdminJobs.status).toBe(403);

    const adminJobs = await request(app).get("/api/v1/admin/jobs").set("Cookie", admin.cookie);
    expect(adminJobs.status).toBe(200);
    expect(adminJobs.body.data.items).toHaveLength(2);

    const adminRetryActive = await request(app)
      .post(`/api/v1/admin/jobs/${retryRes.body.data.latestRun.id as string}/retry`)
      .set("Cookie", admin.cookie)
      .set("X-CSRF-Token", admin.csrf)
      .send({});
    expect(adminRetryActive.status).toBe(409);
  });

  it("streams initial processing snapshot and subsequent progress events over SSE", async () => {
    const teacher = await loginAs("teacher@slate.local");
    const lectureId = await createUploadedLecture(teacher.cookie, teacher.csrf);
    const runId = processingQueue.enqueuedJobs[0]!.runId;

    const server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      server.close();
      throw new Error("Expected numeric port");
    }

    try {
      const controller = new AbortController();
      const response = await fetch(
        `http://127.0.0.1:${address.port}/api/v1/lectures/${lectureId}/events`,
        {
          headers: { Cookie: teacher.cookie },
          signal: controller.signal,
        },
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/event-stream");

      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let received = "";

      const firstChunk = await reader.read();
      received += decoder.decode(firstChunk.value, { stream: true });
      expect(received).toContain("event: processing");
      expect(received).toContain('"currentStage":"QUEUED"');

      await processingQueue.publishProgressEvent({
        lectureId,
        runId,
        processingStatus: "TRANSCRIBING",
        runStatus: "RUNNING",
        currentStage: "TRANSCRIBING",
        progressPercent: 45,
        stageMessage: "Transcribing speech",
        attemptCount: 1,
        errorCode: null,
        safeErrorMessage: null,
        timestamp: new Date().toISOString(),
      });

      const secondChunk = await reader.read();
      received += decoder.decode(secondChunk.value, { stream: true });
      expect(received).toContain('"currentStage":"TRANSCRIBING"');
      expect(received).toContain('"progressPercent":45');

      controller.abort();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
