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
import { ShareRecycleService } from "../services/share-recycle-service.js";
import { TranscriptService } from "../services/transcript-service.js";
import { InMemoryNotesStore } from "./in-memory-notes-store.js";
import { InMemoryShareRecycleStore } from "./in-memory-share-recycle-store.js";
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

function buildMinimalWavHeader(bodyBytes = 64): Buffer {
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

describe("Milestone 9 share links & recycle bin routes", () => {
  let app: Express;
  let lecturesStore: TestLecturesStore;
  let transcriptStore: InMemoryTranscriptStore;
  let notesStore: InMemoryNotesStore;
  let shareRecycleStore: InMemoryShareRecycleStore;
  let auditStore: TestAuditStore;
  let storage: InMemoryStorageAdapter;

  let subjectId = "";
  let lectureId = "";
  let adminCookie = "";
  let adminCsrf = "";
  let teacherACookie = "";
  let teacherACsrf = "";
  let teacherBCookie = "";
  let teacherBCsrf = "";
  let studentCookie = "";
  let studentCsrf = "";

  async function loginAs(email: string, password: string) {
    const login = await request(app).post("/api/v1/auth/login").send({ email, password });
    expect(login.status).toBe(200);
    return {
      cookie: firstCookie(login.headers["set-cookie"]),
      csrf: login.body.data.csrfToken as string,
    };
  }

  beforeEach(async () => {
    const logger = createLogger("silent");
    const authStore = new TestAuthStore();
    const academicsStore = new TestAcademicsStore(authStore);
    auditStore = new TestAuditStore();
    lecturesStore = new TestLecturesStore(authStore, academicsStore);
    const queueClient = new InMemoryProcessingQueueClient();
    const processingStore = new InMemoryProcessingStore(lecturesStore);
    transcriptStore = new InMemoryTranscriptStore(processingStore);
    notesStore = new InMemoryNotesStore(processingStore, transcriptStore);
    shareRecycleStore = new InMemoryShareRecycleStore(
      authStore,
      lecturesStore,
      transcriptStore,
      notesStore,
    );
    storage = new InMemoryStorageAdapter();

    const hash = await argon2.hash("SlatePass123!", { type: argon2.argon2id });
    const adminId = "00000000-0000-4000-8000-000000000010";
    const teacherAId = "00000000-0000-4000-8000-000000000011";
    const teacherBId = "00000000-0000-4000-8000-000000000012";
    const studentId = "00000000-0000-4000-8000-000000000013";

    for (const [id, email, name, role] of [
      [adminId, "admin9@slate.local", "Admin Nine", "ADMIN"],
      [teacherAId, "teacher9a@slate.local", "Prof. Sharma", "TEACHER"],
      [teacherBId, "teacher9b@slate.local", "Prof. Verma", "TEACHER"],
      [studentId, "student9@slate.local", "Student Nine", "STUDENT"],
    ] as const) {
      authStore.seedUser({
        id,
        email,
        displayName: name,
        role,
        status: "ACTIVE",
        passwordHash: hash,
        mustChangePassword: false,
        lastLoginAt: null,
      });
    }

    const course = await academicsStore.createCourse({
      code: "BIO201",
      title: "Molecular Biology",
      description: "",
    });
    const sem = await academicsStore.createSemester({
      courseId: course.id,
      code: "FALL26",
      name: "Fall 2026",
      startsAt: null,
      endsAt: null,
      isActive: true,
    });
    const subj = await academicsStore.createSubject({
      semesterId: sem.id,
      code: "BIO-CELL",
      title: "Cell Signaling",
      description: "",
    });
    subjectId = subj.id;

    // Both Teacher A and Teacher B teach the same subject; Teacher A owns the lecture.
    const now = new Date();
    academicsStore.assignments.set("00000000-0000-4000-8000-000000000501", {
      id: "00000000-0000-4000-8000-000000000501",
      teacherId: teacherAId,
      subjectId,
      assignedById: adminId,
      createdAt: now,
    });
    academicsStore.assignments.set("00000000-0000-4000-8000-000000000502", {
      id: "00000000-0000-4000-8000-000000000502",
      teacherId: teacherBId,
      subjectId,
      assignedById: adminId,
      createdAt: now,
    });
    await academicsStore.createStudentEnrollment({
      studentId,
      semesterId: sem.id,
      subjectId,
      status: "ACTIVE",
      enrolledById: adminId,
    });

    const config = parseAppConfig({
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://slate:slate@localhost:5432/slate",
      REDIS_URL: "redis://localhost:6379",
      SESSION_SECRET: "unit-test-session-secret-at-least-32-chars!!",
      APP_ORIGIN: "http://localhost:5173",
      TRASH_RETENTION_DAYS: "30",
    });

    const auditService = new AuditService(auditStore);
    const processingService = new ProcessingService(
      processingStore,
      queueClient,
      auditService,
      logger,
    );
    const shareRecycleService = new ShareRecycleService(shareRecycleStore, storage, auditService, {
      appOrigin: config.appOrigin,
      trashRetentionDays: config.trashRetentionDays,
    });

    app = createApp({
      config,
      logger,
      authService: new AuthService(authStore, auditService, {
        sessionSecret: config.sessionSecret,
        sessionIdleTtlMinutes: config.sessionIdleTtlMinutes,
        sessionAbsoluteTtlHours: config.sessionAbsoluteTtlHours,
      }),
      auditService,
      healthService: new HealthService(new TestHealthProbe()),
      academicsService: new AcademicsService(academicsStore, auditService),
      lecturesService: new LecturesService(
        lecturesStore,
        storage,
        new StubAudioInspector(storage),
        auditService,
        {
          maxAudioUploadBytes: 50 * 1024 * 1024,
          maxAudioDurationSeconds: 7200,
          studentAudioPlaybackEnabled: false,
        },
        processingService,
      ),
      processingService,
      transcriptService: new TranscriptService(transcriptStore, auditService),
      notesService: new NotesService(notesStore, auditService, processingService),
      shareRecycleService,
      enableRequestLogging: false,
    });

    ({ cookie: adminCookie, csrf: adminCsrf } = await loginAs(
      "admin9@slate.local",
      "SlatePass123!",
    ));
    ({ cookie: teacherACookie, csrf: teacherACsrf } = await loginAs(
      "teacher9a@slate.local",
      "SlatePass123!",
    ));
    ({ cookie: teacherBCookie, csrf: teacherBCsrf } = await loginAs(
      "teacher9b@slate.local",
      "SlatePass123!",
    ));
    ({ cookie: studentCookie, csrf: studentCsrf } = await loginAs(
      "student9@slate.local",
      "SlatePass123!",
    ));

    // Teacher A creates a lecture with active transcript + notes (remains REVIEW_REQUIRED initially)
    const initRes = await request(app)
      .post("/api/v1/lectures/uploads")
      .set("Cookie", teacherACookie)
      .set("X-CSRF-Token", teacherACsrf)
      .send({
        subjectId,
        title: "GPCR Pathways",
        description: "Receptor cascades",
        languageHint: "EN",
        filename: "gpcr.wav",
        mimeType: "audio/wav",
        sizeBytes: 108,
      });
    expect(initRes.status).toBe(201);
    const uploadId = initRes.body.data.uploadId as string;

    const putRes = await request(app)
      .put(`/api/v1/lectures/uploads/${uploadId}/content`)
      .set("Cookie", teacherACookie)
      .set("X-CSRF-Token", teacherACsrf)
      .set("Content-Type", "audio/wav")
      .send(buildMinimalWavHeader(64));
    expect(putRes.status).toBe(200);

    const completeRes = await request(app)
      .post(`/api/v1/lectures/uploads/${uploadId}/complete`)
      .set("Cookie", teacherACookie)
      .set("X-CSRF-Token", teacherACsrf)
      .send();
    expect(completeRes.status).toBe(201);
    lectureId = (completeRes.body.data as LectureDetailDto).id;

    const stored = lecturesStore.lectures.get(lectureId)!;
    stored.summary.processingStatus = "REVIEW_REQUIRED";

    const tv = transcriptStore.seedTranscript({
      lectureId,
      languageMode: "ENGLISH",
      speakers: [
        {
          providerLabel: "SPEAKER_00",
          displayLabel: "Prof. Sharma",
          speakerKind: "TEACHER",
          isPrimaryTeacher: true,
        },
      ],
      segments: [{ startMs: 0, endMs: 4000, text: "Welcome to GPCR signaling.", speakerIndex: 0 }],
    });
    stored.activeTranscriptVersionId = tv.version.id;

    const nv = notesStore.seedNotes({
      lectureId,
      transcriptVersionId: tv.version.id,
      languageMode: "ENGLISH",
      content: {
        schemaVersion: 1,
        title: "GPCR Pathways",
        overview: "Overview of G-protein coupled receptors.",
        learningObjectives: ["Explain G-alpha subunit activation"],
        sections: [
          {
            heading: "Receptor Activation",
            summary: "Conformational shift activates Gs.",
            keyPoints: ["GDP-GTP exchange"],
            definitions: [],
            examples: [],
            sourceSegmentIds: [],
          },
        ],
        importantTerms: [{ term: "GPCR", explanation: "G-protein coupled receptor" }],
        recap: ["GPCR signaling amplifies extracellular cues."],
        questionsForRevision: ["What exchanges for GDP on G-alpha?"],
      },
    });
    stored.activeNotesVersionId = nv.version.id;
  });

  it("enforces ownership and published-only rules for share links, public access, and immediate revocation", async () => {
    // Draft lecture cannot get share link (409)
    const draftShare = await request(app)
      .post(`/api/v1/lectures/${lectureId}/share-links`)
      .set("Cookie", teacherACookie)
      .set("X-CSRF-Token", teacherACsrf)
      .send({ label: "Public handoff" });
    expect(draftShare.status).toBe(409);

    // Non-owner assigned teacher B gets 403 even before publish state check
    const teacherBShare = await request(app)
      .post(`/api/v1/lectures/${lectureId}/share-links`)
      .set("Cookie", teacherBCookie)
      .set("X-CSRF-Token", teacherBCsrf)
      .send({ label: "Unauthorized" });
    expect(teacherBShare.status).toBe(403);

    // Student gets 403
    const studentShare = await request(app)
      .post(`/api/v1/lectures/${lectureId}/share-links`)
      .set("Cookie", studentCookie)
      .set("X-CSRF-Token", studentCsrf)
      .send({ label: "Student attempt" });
    expect(studentShare.status).toBe(403);

    // Owner publishes lecture -> creates unguessable share link (default no expiry)
    const pubRes = await request(app)
      .post(`/api/v1/lectures/${lectureId}/publish`)
      .set("Cookie", teacherACookie)
      .set("X-CSRF-Token", teacherACsrf)
      .send();
    expect(pubRes.status).toBe(200);

    const createRes = await request(app)
      .post(`/api/v1/lectures/${lectureId}/share-links`)
      .set("Cookie", teacherACookie)
      .set("X-CSRF-Token", teacherACsrf)
      .send({ label: "Guest Lecture Link" });
    expect(createRes.status).toBe(201);
    const token = createRes.body.data.token as string;
    const shareLinkId = createRes.body.data.shareLink.id as string;
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(createRes.body.data.shareLink.expiresAt).toBeNull();
    expect(createRes.body.data.shareUrl).toBe(`http://localhost:5173/shared/${token}`);

    // Audit metadata never leaks raw token
    const auditSerialized = JSON.stringify(auditStore.events);
    expect(auditSerialized).not.toContain(token);

    // Unauthenticated public viewer accesses /api/v1/shared/:token
    const publicRes = await request(app).get(`/api/v1/shared/${token}`);
    expect(publicRes.status).toBe(200);
    expect(publicRes.headers["cache-control"]).toContain("no-store");
    expect(publicRes.body.data.lecture.title).toBe("GPCR Pathways");
    expect(publicRes.body.data.transcript.segments).toHaveLength(1);
    expect(publicRes.body.data.notes.content.overview).toContain("G-protein");

    // Non-owner teacher B cannot list or revoke links (403)
    const listB = await request(app)
      .get(`/api/v1/lectures/${lectureId}/share-links`)
      .set("Cookie", teacherBCookie);
    expect(listB.status).toBe(403);

    const revokeB = await request(app)
      .delete(`/api/v1/lectures/${lectureId}/share-links/${shareLinkId}`)
      .set("Cookie", teacherBCookie)
      .set("X-CSRF-Token", teacherBCsrf);
    expect(revokeB.status).toBe(403);

    // Unpublishing hides shared view immediately (404)
    await request(app)
      .post(`/api/v1/lectures/${lectureId}/unpublish`)
      .set("Cookie", teacherACookie)
      .set("X-CSRF-Token", teacherACsrf)
      .send();
    expect((await request(app).get(`/api/v1/shared/${token}`)).status).toBe(404);

    // Re-publishing allows link again until revoked
    await request(app)
      .post(`/api/v1/lectures/${lectureId}/publish`)
      .set("Cookie", teacherACookie)
      .set("X-CSRF-Token", teacherACsrf)
      .send();
    expect((await request(app).get(`/api/v1/shared/${token}`)).status).toBe(200);

    // Revoking share link returns 204 and immediately invalidates public access
    const revokeA = await request(app)
      .delete(`/api/v1/lectures/${lectureId}/share-links/${shareLinkId}`)
      .set("Cookie", teacherACookie)
      .set("X-CSRF-Token", teacherACsrf);
    expect(revokeA.status).toBe(204);

    expect((await request(app).get(`/api/v1/shared/${token}`)).status).toBe(404);
    expect((await request(app).get("/api/v1/shared/invalid-short")).status).toBe(404);

    // Link list shows revokedAt and accessCount = 2
    const listA = await request(app)
      .get(`/api/v1/lectures/${lectureId}/share-links`)
      .set("Cookie", teacherACookie);
    expect(listA.status).toBe(200);
    expect(listA.body.data.items[0].revokedAt).not.toBeNull();
    expect(listA.body.data.items[0].accessCount).toBe(2);
  });

  it("enforces recycle bin isolation, owner/admin-only restore, and pre-expiry purge protection", async () => {
    await request(app)
      .post(`/api/v1/lectures/${lectureId}/publish`)
      .set("Cookie", teacherACookie)
      .set("X-CSRF-Token", teacherACsrf)
      .send();

    const activeShare = await request(app)
      .post(`/api/v1/lectures/${lectureId}/share-links`)
      .set("Cookie", teacherACookie)
      .set("X-CSRF-Token", teacherACsrf)
      .send({});
    const token = activeShare.body.data.token as string;

    // Non-owner teacher B cannot trash Teacher A's lecture
    const trashB = await request(app)
      .delete(`/api/v1/lectures/${lectureId}`)
      .set("Cookie", teacherBCookie)
      .set("X-CSRF-Token", teacherBCsrf);
    expect(trashB.status).toBe(403);

    // Owner Teacher A trashes lecture -> 204
    const trashA = await request(app)
      .delete(`/api/v1/lectures/${lectureId}`)
      .set("Cookie", teacherACookie)
      .set("X-CSRF-Token", teacherACsrf);
    expect(trashA.status).toBe(204);

    // Hidden from normal lectures list & student view & public share link
    const listTeacher = await request(app).get("/api/v1/lectures").set("Cookie", teacherACookie);
    expect(listTeacher.body.data.items).toHaveLength(0);
    const listStudent = await request(app).get("/api/v1/lectures").set("Cookie", studentCookie);
    expect(listStudent.body.data.items).toHaveLength(0);
    expect((await request(app).get(`/api/v1/shared/${token}`)).status).toBe(404);

    // Teacher B does NOT see Teacher A's lecture in /trash or /recycle-bin
    const trashListB = await request(app)
      .get("/api/v1/lectures/trash")
      .set("Cookie", teacherBCookie);
    expect(trashListB.status).toBe(200);
    expect(trashListB.body.data.items).toHaveLength(0);

    // Teacher A & Admin see it in both /api/v1/lectures/trash and /api/v1/recycle-bin
    const trashListA = await request(app)
      .get("/api/v1/lectures/trash")
      .set("Cookie", teacherACookie);
    expect(trashListA.status).toBe(200);
    expect(trashListA.body.data.items).toHaveLength(1);
    expect(trashListA.body.data.items[0].canRestore).toBe(true);

    const recycleAdmin = await request(app).get("/api/v1/recycle-bin").set("Cookie", adminCookie);
    expect(recycleAdmin.status).toBe(200);
    expect(recycleAdmin.body.data.items).toHaveLength(1);

    // Non-owner Teacher B cannot restore Teacher A's lecture (403)
    const restoreB = await request(app)
      .post(`/api/v1/lectures/${lectureId}/restore`)
      .set("Cookie", teacherBCookie)
      .set("X-CSRF-Token", teacherBCsrf);
    expect(restoreB.status).toBe(403);

    // Admin cannot force purge before 30-day purgeAfter elapses (409)
    const earlyPurge = await request(app)
      .post(`/api/v1/admin/lectures/${lectureId}/purge`)
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf);
    expect(earlyPurge.status).toBe(409);

    // Admin restores lecture -> returns to previous PUBLISHED state
    const restoreAdmin = await request(app)
      .post(`/api/v1/lectures/${lectureId}/restore`)
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf);
    expect(restoreAdmin.status).toBe(200);
    expect(restoreAdmin.body.data.publicationStatus).toBe("PUBLISHED");

    // Student & active public link regain access cleanly
    expect(
      (await request(app).get("/api/v1/lectures").set("Cookie", studentCookie)).body.data.items,
    ).toHaveLength(1);
    expect((await request(app).get(`/api/v1/shared/${token}`)).status).toBe(200);
  });
});
