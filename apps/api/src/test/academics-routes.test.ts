import { parseAppConfig } from "@slate/config";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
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

describe("API Milestone 2 academic hierarchy, user provisioning, assignments, enrollments & scope", () => {
  let authStore: TestAuthStore;
  let auditStore: TestAuditStore;
  let app: ReturnType<typeof createApp>;

  const config = parseAppConfig({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    APP_ORIGIN: "http://localhost:5173",
    DATABASE_URL: "postgresql://slate:pass@127.0.0.1:5432/slate",
    REDIS_URL: "redis://127.0.0.1:6379",
    SESSION_SECRET: "test-session-secret-minimum-32-characters-long",
    COOKIE_SECURE: "false",
    LOGIN_RATE_LIMIT_MAX: "50",
  });

  beforeEach(async () => {
    authStore = new TestAuthStore();
    auditStore = new TestAuditStore();
    const healthProbe = new TestHealthProbe();
    const pwHash = await hashPassword("ValidPassword-2026!");

    authStore.seedUser({
      id: "00000000-0000-4000-8000-000000000001",
      email: "admin@slate.local",
      displayName: "Admin User",
      passwordHash: pwHash,
      role: "ADMIN",
      status: "ACTIVE",
      mustChangePassword: false,
      lastLoginAt: null,
    });

    const auditService = new AuditService(auditStore);
    const academicsStore = new TestAcademicsStore(authStore);
    const academicsService = new AcademicsService(academicsStore, auditService);
    const memStorage = new InMemoryStorageAdapter();
    const lecturesService = new LecturesService(
      new TestLecturesStore(authStore, academicsStore),
      memStorage,
      new StubAudioInspector(memStorage),
      auditService,
      {
        maxAudioUploadBytes: config.maxAudioUploadBytes,
        maxAudioDurationSeconds: config.maxAudioDurationSeconds,
        studentAudioPlaybackEnabled: config.studentAudioPlaybackEnabled,
      },
    );
    const authService = new AuthService(authStore, auditService, {
      sessionSecret: config.sessionSecret,
      sessionIdleTtlMinutes: config.sessionIdleTtlMinutes,
      sessionAbsoluteTtlHours: config.sessionAbsoluteTtlHours,
    });
    const healthService = new HealthService(healthProbe);

    app = createApp({
      config,
      logger: createLogger("silent"),
      authService,
      auditService,
      healthService,
      academicsService,
      lecturesService,
      enableRequestLogging: false,
    });
  });

  async function loginAs(email: string, password: string) {
    const res = await request(app).post("/api/v1/auth/login").send({ email, password });
    expect(res.status).toBe(200);
    return {
      cookie: firstCookie(res.headers["set-cookie"]),
      csrf: res.body.data.csrfToken as string,
      user: res.body.data.user as { id: string; mustChangePassword: boolean; role: string },
    };
  }

  it("provisions users, builds academic hierarchy, assigns teachers/students, scopes subjects, and enforces password reset + disable", async () => {
    const admin = await loginAs("admin@slate.local", "ValidPassword-2026!");

    // Admin creates teacher & student with temporary passwords
    const teacherRes = await request(app)
      .post("/api/v1/admin/users")
      .set("Cookie", admin.cookie)
      .set("X-CSRF-Token", admin.csrf)
      .send({
        email: "Prof.Sharma@Slate.Local",
        displayName: "Prof. Sharma",
        role: "TEACHER",
        status: "INVITED",
        temporaryPassword: "TempTeacher-2026!",
      });
    expect(teacherRes.status).toBe(201);
    expect(teacherRes.body.data.email).toBe("prof.sharma@slate.local");
    expect(teacherRes.body.data.mustChangePassword).toBe(true);
    const teacherId = teacherRes.body.data.id as string;

    const studentRes = await request(app)
      .post("/api/v1/admin/users")
      .set("Cookie", admin.cookie)
      .set("X-CSRF-Token", admin.csrf)
      .send({
        email: "aarav@slate.local",
        displayName: "Aarav Kumar",
        role: "STUDENT",
        status: "INVITED",
        temporaryPassword: "TempStudent-2026!",
      });
    expect(studentRes.status).toBe(201);
    const studentId = studentRes.body.data.id as string;

    // Duplicate email rejected cleanly with 409 CONFLICT
    const dupUserRes = await request(app)
      .post("/api/v1/admin/users")
      .set("Cookie", admin.cookie)
      .set("X-CSRF-Token", admin.csrf)
      .send({
        email: "aarav@slate.local",
        displayName: "Duplicate",
        role: "STUDENT",
        status: "INVITED",
        temporaryPassword: "TempStudent-2026!",
      });
    expect(dupUserRes.status).toBe(409);
    expect(dupUserRes.body.error.code).toBe("CONFLICT");

    // Create Course -> Semester -> 2 Subjects
    const courseRes = await request(app)
      .post("/api/v1/admin/courses")
      .set("Cookie", admin.cookie)
      .set("X-CSRF-Token", admin.csrf)
      .send({ code: "cs101", title: "Computer Science" });
    expect(courseRes.status).toBe(201);
    expect(courseRes.body.data.code).toBe("CS101");
    const courseId = courseRes.body.data.id as string;

    const semRes = await request(app)
      .post("/api/v1/admin/semesters")
      .set("Cookie", admin.cookie)
      .set("X-CSRF-Token", admin.csrf)
      .send({ courseId, code: "2026-fall", name: "Fall 2026", isActive: true });
    expect(semRes.status).toBe(201);
    const semesterId = semRes.body.data.id as string;

    const subj1Res = await request(app)
      .post("/api/v1/admin/subjects")
      .set("Cookie", admin.cookie)
      .set("X-CSRF-Token", admin.csrf)
      .send({ semesterId, code: "algo", title: "Algorithms" });
    expect(subj1Res.status).toBe(201);
    const subj1Id = subj1Res.body.data.id as string;

    const subj2Res = await request(app)
      .post("/api/v1/admin/subjects")
      .set("Cookie", admin.cookie)
      .set("X-CSRF-Token", admin.csrf)
      .send({ semesterId, code: "os", title: "Operating Systems" });
    expect(subj2Res.status).toBe(201);
    const subj2Id = subj2Res.body.data.id as string;

    // Assign teacher only to subj1; reject assigning student as teacher
    const badAssignRes = await request(app)
      .post(`/api/v1/admin/users/${studentId}/assignments`)
      .set("Cookie", admin.cookie)
      .set("X-CSRF-Token", admin.csrf)
      .send({ subjectId: subj1Id });
    expect(badAssignRes.status).toBe(422);

    const assignRes = await request(app)
      .post(`/api/v1/admin/users/${teacherId}/assignments`)
      .set("Cookie", admin.cookie)
      .set("X-CSRF-Token", admin.csrf)
      .send({ subjectId: subj1Id });
    expect(assignRes.status).toBe(201);

    // Enroll student only in subj2 (per-subject scope)
    const enrollRes = await request(app)
      .post(`/api/v1/admin/students/${studentId}/enrollments`)
      .set("Cookie", admin.cookie)
      .set("X-CSRF-Token", admin.csrf)
      .send({ semesterId, subjectId: subj2Id, status: "ACTIVE" });
    expect(enrollRes.status).toBe(201);

    // Teacher logs in, completes mandatory password change, sees only subj1
    const tLogin = await loginAs("prof.sharma@slate.local", "TempTeacher-2026!");
    expect(tLogin.user.mustChangePassword).toBe(true);
    const tBlocked = await request(app)
      .get("/api/v1/academics/my-subjects")
      .set("Cookie", tLogin.cookie);
    expect(tBlocked.status).toBe(403);
    expect(tBlocked.body.error.code).toBe("PASSWORD_CHANGE_REQUIRED");

    const tRotated = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Cookie", tLogin.cookie)
      .set("X-CSRF-Token", tLogin.csrf)
      .send({
        currentPassword: "TempTeacher-2026!",
        newPassword: "TeacherRealPass-2026!",
      });
    expect(tRotated.status).toBe(200);
    const teacherCookie = firstCookie(tRotated.headers["set-cookie"]);

    const teacherSubjects = await request(app)
      .get("/api/v1/academics/my-subjects")
      .set("Cookie", teacherCookie);
    expect(teacherSubjects.status).toBe(200);
    expect(teacherSubjects.body.data.items).toHaveLength(1);
    expect(teacherSubjects.body.data.items[0].subjectId).toBe(subj1Id);

    // Student cannot call admin endpoints (403) and sees only subj2
    const sLogin = await loginAs("aarav@slate.local", "TempStudent-2026!");
    const sRotated = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Cookie", sLogin.cookie)
      .set("X-CSRF-Token", sLogin.csrf)
      .send({
        currentPassword: "TempStudent-2026!",
        newPassword: "StudentRealPass-2026!",
      });
    const studentCookie = firstCookie(sRotated.headers["set-cookie"]);

    const forbiddenAdmin = await request(app)
      .get("/api/v1/admin/users")
      .set("Cookie", studentCookie);
    expect(forbiddenAdmin.status).toBe(403);

    const studentSubjects = await request(app)
      .get("/api/v1/academics/my-subjects")
      .set("Cookie", studentCookie);
    expect(studentSubjects.status).toBe(200);
    expect(studentSubjects.body.data.items).toHaveLength(1);
    expect(studentSubjects.body.data.items[0].subjectId).toBe(subj2Id);

    // Admin resets teacher password -> revokes existing session & sets mustChangePassword=true
    const resetRes = await request(app)
      .post(`/api/v1/admin/users/${teacherId}/reset-password`)
      .set("Cookie", admin.cookie)
      .set("X-CSRF-Token", admin.csrf)
      .send({ temporaryPassword: "ResetTeacher-2026!" });
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.data.mustChangePassword).toBe(true);

    const revokedTeacherRes = await request(app)
      .get("/api/v1/academics/my-subjects")
      .set("Cookie", teacherCookie);
    expect(revokedTeacherRes.status).toBe(401);

    // Admin disables student -> revokes active session immediately
    const disableRes = await request(app)
      .patch(`/api/v1/admin/users/${studentId}`)
      .set("Cookie", admin.cookie)
      .set("X-CSRF-Token", admin.csrf)
      .send({ status: "DISABLED" });
    expect(disableRes.status).toBe(200);
    expect(disableRes.body.data.status).toBe("DISABLED");

    const disabledStudentMe = await request(app)
      .get("/api/v1/auth/me")
      .set("Cookie", studentCookie);
    expect(disabledStudentMe.status).toBe(401);

    // Audit trail recorded all mutations without password leakage
    const auditActions = auditStore.events.map((e) => e.action);
    expect(auditActions).toContain("USER_CREATED");
    expect(auditActions).toContain("COURSE_CREATED");
    expect(auditActions).toContain("TEACHER_ASSIGNED");
    expect(auditActions).toContain("STUDENT_ENROLLED");
    expect(auditActions).toContain("USER_PASSWORD_RESET");
    expect(auditActions).toContain("USER_UPDATED");
    expect(JSON.stringify(auditStore.events)).not.toContain("ResetTeacher-2026!");
  });
});
