import { parseAppConfig } from "@slate/config";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { AppError } from "../lib/errors.js";
import { hashPassword } from "../lib/crypto.js";
import { createLogger } from "../lib/logger.js";
import { AcademicsService } from "../services/academics-service.js";
import { AuditService } from "../services/audit-service.js";
import { AuthService } from "../services/auth-service.js";
import { HealthService } from "../services/health-service.js";
import { LecturesService } from "../services/lectures-service.js";
import {
  InMemoryStorageAdapter,
  StubAudioInspector,
  TestAcademicsStore,
  TestAuditStore,
  TestAuthStore,
  TestHealthProbe,
  TestLecturesStore,
} from "./in-memory-test-doubles.js";

function firstCookie(header: string[] | string | undefined): string {
  if (Array.isArray(header)) return header[0] ?? "";
  return header ?? "";
}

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

describe("API Milestone 3 audio-only lecture upload & RBAC visibility", () => {
  let authStore: TestAuthStore;
  let academicsStore: TestAcademicsStore;
  let auditStore: TestAuditStore;
  let storage: InMemoryStorageAdapter;
  let inspector: StubAudioInspector;
  let lecturesStore: TestLecturesStore;
  let app: ReturnType<typeof createApp>;

  const assignedSubjectId = "00000000-0000-4000-8000-000000000301";
  const unassignedSubjectId = "00000000-0000-4000-8000-000000000302";

  const config = parseAppConfig({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    APP_ORIGIN: "http://localhost:5173",
    DATABASE_URL: "postgresql://slate:pass@127.0.0.1:5432/slate",
    REDIS_URL: "redis://127.0.0.1:6379",
    SESSION_SECRET: "test-session-secret-minimum-32-characters-long",
    COOKIE_SECURE: "false",
    LOGIN_RATE_LIMIT_MAX: "50",
    MAX_AUDIO_UPLOAD_BYTES: "4096",
  });

  beforeEach(async () => {
    authStore = new TestAuthStore();
    auditStore = new TestAuditStore();
    academicsStore = new TestAcademicsStore(authStore);
    storage = new InMemoryStorageAdapter();
    inspector = new StubAudioInspector(storage);
    lecturesStore = new TestLecturesStore(authStore, academicsStore);

    const pwHash = await hashPassword("ValidPassword-2026!");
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
      code: "CS101",
      title: "Computer Science",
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
    academicsStore.subjects.set(assignedSubjectId, {
      id: assignedSubjectId,
      semesterId,
      code: "ALGO",
      title: "Algorithms",
      description: "",
      isArchived: false,
      createdAt: now,
      updatedAt: now,
    });
    academicsStore.subjects.set(unassignedSubjectId, {
      id: unassignedSubjectId,
      semesterId,
      code: "OS",
      title: "Operating Systems",
      description: "",
      isArchived: false,
      createdAt: now,
      updatedAt: now,
    });
    academicsStore.assignments.set("00000000-0000-4000-8000-000000000401", {
      id: "00000000-0000-4000-8000-000000000401",
      teacherId: "00000000-0000-4000-8000-000000000002",
      subjectId: assignedSubjectId,
      assignedById: "00000000-0000-4000-8000-000000000001",
      createdAt: now,
    });
    academicsStore.enrollments.set("00000000-0000-4000-8000-000000000501", {
      id: "00000000-0000-4000-8000-000000000501",
      studentId: "00000000-0000-4000-8000-000000000003",
      semesterId,
      subjectId: assignedSubjectId,
      status: "ACTIVE",
      enrolledById: "00000000-0000-4000-8000-000000000001",
      createdAt: now,
      updatedAt: now,
    });

    const auditService = new AuditService(auditStore);
    const academicsService = new AcademicsService(academicsStore, auditService);
    const lecturesService = new LecturesService(lecturesStore, storage, inspector, auditService, {
      maxAudioUploadBytes: config.maxAudioUploadBytes,
      maxAudioDurationSeconds: config.maxAudioDurationSeconds,
      studentAudioPlaybackEnabled: config.studentAudioPlaybackEnabled,
    });
    const authService = new AuthService(authStore, auditService, {
      sessionSecret: config.sessionSecret,
      sessionIdleTtlMinutes: config.sessionIdleTtlMinutes,
      sessionAbsoluteTtlHours: config.sessionAbsoluteTtlHours,
    });

    app = createApp({
      config,
      logger: createLogger("silent"),
      authService,
      auditService,
      healthService: new HealthService(new TestHealthProbe()),
      academicsService,
      lecturesService,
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

  it("uploads audio for assigned teacher with opaque storage key and hides unpublished lectures from students", async () => {
    const teacher = await loginAs("teacher@slate.local");
    const wav = buildMinimalWavHeader(64);

    // Unassigned subject blocked for teacher
    const forbiddenInit = await request(app)
      .post("/api/v1/lectures/uploads")
      .set("Cookie", teacher.cookie)
      .set("X-CSRF-Token", teacher.csrf)
      .send({
        subjectId: unassignedSubjectId,
        title: "Unauthorized Upload",
        languageHint: "HINGLISH",
        filename: "lecture.wav",
        mimeType: "audio/wav",
        sizeBytes: wav.byteLength,
      });
    expect(forbiddenInit.status).toBe(403);

    // Video upload rejected immediately
    const videoInit = await request(app)
      .post("/api/v1/lectures/uploads")
      .set("Cookie", teacher.cookie)
      .set("X-CSRF-Token", teacher.csrf)
      .send({
        subjectId: assignedSubjectId,
        title: "Video Attempt",
        languageHint: "EN",
        filename: "lecture.mp4",
        mimeType: "video/mp4",
        sizeBytes: wav.byteLength,
      });
    expect(videoInit.status).toBe(415);
    expect(videoInit.body.error.code).toBe("UNSUPPORTED_MEDIA_TYPE");

    // Path-traversal filename sanitized into opaque UUID key
    const initRes = await request(app)
      .post("/api/v1/lectures/uploads")
      .set("Cookie", teacher.cookie)
      .set("X-CSRF-Token", teacher.csrf)
      .send({
        subjectId: assignedSubjectId,
        title: "Dynamic Programming Lecture 1",
        languageHint: "HINGLISH",
        lectureDate: "2026-11-12",
        filename: "../../evil-path/lecture-01.wav",
        mimeType: "audio/wav",
        sizeBytes: wav.byteLength,
      });
    expect(initRes.status).toBe(201);
    const { uploadId, uploadPath, completePath } = initRes.body.data as {
      uploadId: string;
      uploadPath: string;
      completePath: string;
    };

    const sessionRecord = lecturesStore.uploadSessions.get(uploadId)!;
    expect(sessionRecord.storageKey).not.toContain("evil-path");
    expect(sessionRecord.storageKey).not.toContain("..");

    const putRes = await request(app)
      .put(uploadPath)
      .set("Cookie", teacher.cookie)
      .set("X-CSRF-Token", teacher.csrf)
      .set("Content-Type", "audio/wav")
      .send(wav);
    expect(putRes.status).toBe(200);
    expect(putRes.body.data.status).toBe("UPLOADED");

    const completeRes = await request(app)
      .post(completePath)
      .set("Cookie", teacher.cookie)
      .set("X-CSRF-Token", teacher.csrf)
      .send({});
    expect(completeRes.status).toBe(201);
    expect(completeRes.body.data.processingStatus).toBe("QUEUED");
    expect(completeRes.body.data.publicationStatus).toBe("DRAFT");
    expect(completeRes.body.data.durationMs).toBe(120_000);
    const lectureId = completeRes.body.data.id as string;

    // Teacher sees draft lecture in library + detail
    const teacherList = await request(app).get("/api/v1/lectures").set("Cookie", teacher.cookie);
    expect(teacherList.status).toBe(200);
    expect(teacherList.body.data.items).toHaveLength(1);

    // Enrolled student CANNOT see DRAFT lecture or create upload sessions
    const student = await loginAs("student@slate.local");
    const studentList = await request(app).get("/api/v1/lectures").set("Cookie", student.cookie);
    expect(studentList.status).toBe(200);
    expect(studentList.body.data.items).toHaveLength(0);

    const studentDetail = await request(app)
      .get(`/api/v1/lectures/${lectureId}`)
      .set("Cookie", student.cookie);
    expect(studentDetail.status).toBe(403);

    const studentUploadAttempt = await request(app)
      .post("/api/v1/lectures/uploads")
      .set("Cookie", student.cookie)
      .set("X-CSRF-Token", student.csrf)
      .send({
        subjectId: assignedSubjectId,
        title: "Nope",
        languageHint: "EN",
        filename: "x.wav",
        mimeType: "audio/wav",
        sizeBytes: 64,
      });
    expect(studentUploadAttempt.status).toBe(403);
  });

  it("rejects oversized streams and deletes storage objects when media inspection fails", async () => {
    const teacher = await loginAs("teacher@slate.local");

    const oversizeMeta = await request(app)
      .post("/api/v1/lectures/uploads")
      .set("Cookie", teacher.cookie)
      .set("X-CSRF-Token", teacher.csrf)
      .send({
        subjectId: assignedSubjectId,
        title: "Declared Too Big",
        languageHint: "EN",
        filename: "big.wav",
        mimeType: "audio/wav",
        sizeBytes: 10_000,
      });
    expect(oversizeMeta.status).toBe(413);
    expect(oversizeMeta.body.error.code).toBe("FILE_TOO_LARGE");

    // Stream exceeding limit despite small declared size
    const smallDeclared = await request(app)
      .post("/api/v1/lectures/uploads")
      .set("Cookie", teacher.cookie)
      .set("X-CSRF-Token", teacher.csrf)
      .send({
        subjectId: assignedSubjectId,
        title: "Sneaky Oversized",
        languageHint: "EN",
        filename: "sneaky.wav",
        mimeType: "audio/wav",
        sizeBytes: 500,
      });
    expect(smallDeclared.status).toBe(201);

    const bigStreamRes = await request(app)
      .put(smallDeclared.body.data.uploadPath as string)
      .set("Cookie", teacher.cookie)
      .set("X-CSRF-Token", teacher.csrf)
      .set("Content-Type", "audio/wav")
      .send(Buffer.alloc(5000, 7));
    expect(bigStreamRes.status).toBe(413);

    // Failed media inspection on completion cleans up uploaded object
    const spoofedInit = await request(app)
      .post("/api/v1/lectures/uploads")
      .set("Cookie", teacher.cookie)
      .set("X-CSRF-Token", teacher.csrf)
      .send({
        subjectId: assignedSubjectId,
        title: "Spoofed Container",
        languageHint: "EN",
        filename: "fake.wav",
        mimeType: "audio/wav",
        sizeBytes: 100,
      });
    expect(spoofedInit.status).toBe(201);
    const spoofUploadId = spoofedInit.body.data.uploadId as string;
    const spoofKey = lecturesStore.uploadSessions.get(spoofUploadId)!.storageKey;

    await request(app)
      .put(spoofedInit.body.data.uploadPath as string)
      .set("Cookie", teacher.cookie)
      .set("X-CSRF-Token", teacher.csrf)
      .set("Content-Type", "audio/wav")
      .send(buildMinimalWavHeader(20));
    expect(storage.objects.has(spoofKey)).toBe(true);

    inspector.rejectError = new AppError({
      statusCode: 415,
      code: "UNSUPPORTED_MEDIA_TYPE",
      message: "Video streams are not permitted.",
    });

    const failComplete = await request(app)
      .post(spoofedInit.body.data.completePath as string)
      .set("Cookie", teacher.cookie)
      .set("X-CSRF-Token", teacher.csrf)
      .send({});
    expect(failComplete.status).toBe(415);
    expect(storage.objects.has(spoofKey)).toBe(false);
  });
});
