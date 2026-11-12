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

function extractCookieValue(setCookieHeaders: string[] | string | undefined, name: string): string {
  const list = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
      ? [setCookieHeaders]
      : [];
  const prefix = `${name}=`;
  const match = list.find((c) => c.startsWith(prefix));
  if (!match) {
    throw new Error(`Cookie ${name} not found in Set-Cookie`);
  }
  return match;
}

describe("API Milestone 0 & 1 HTTP contracts, auth, cookies, CSRF and RBAC", () => {
  let authStore: TestAuthStore;
  let auditStore: TestAuditStore;
  let healthProbe: TestHealthProbe;
  let app: ReturnType<typeof createApp>;

  const config = parseAppConfig({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    APP_ORIGIN: "http://localhost:5173",
    DATABASE_URL: "postgresql://slate:pass@127.0.0.1:5432/slate",
    REDIS_URL: "redis://127.0.0.1:6379",
    SESSION_SECRET: "test-session-secret-minimum-32-characters-long",
    COOKIE_SECURE: "false",
    LOGIN_RATE_LIMIT_MAX: "10",
  });

  beforeEach(async () => {
    authStore = new TestAuthStore();
    auditStore = new TestAuditStore();
    healthProbe = new TestHealthProbe();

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
    authStore.seedUser({
      id: "00000000-0000-4000-8000-000000000002",
      email: "teacher@slate.local",
      displayName: "Teacher User",
      passwordHash: pwHash,
      role: "TEACHER",
      status: "ACTIVE",
      mustChangePassword: true,
      lastLoginAt: null,
    });
    authStore.seedUser({
      id: "00000000-0000-4000-8000-000000000003",
      email: "student@slate.local",
      displayName: "Student User",
      passwordHash: pwHash,
      role: "STUDENT",
      status: "ACTIVE",
      mustChangePassword: false,
      lastLoginAt: null,
    });
    authStore.seedUser({
      id: "00000000-0000-4000-8000-000000000004",
      email: "disabled@slate.local",
      displayName: "Disabled User",
      passwordHash: pwHash,
      role: "STUDENT",
      status: "DISABLED",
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

  it("exposes minimal public health without leaking infra details and returns 503 when unhealthy", async () => {
    const okRes = await request(app).get("/health");
    expect(okRes.status).toBe(200);
    expect(okRes.body.data).toEqual({ status: "ok" });
    expect(okRes.body.data.services).toBeUndefined();

    healthProbe.redisOk = false;
    const downRes = await request(app).get("/api/v1/health");
    expect(downRes.status).toBe(503);
    expect(downRes.body.error.code).toBe("DEPENDENCY_UNAVAILABLE");
  });

  it("does not expose public registration endpoints", async () => {
    const registerRes = await request(app).post("/api/v1/auth/register").send({
      email: "x@y.com",
      password: "Password12345!",
    });
    expect(registerRes.status).toBe(404);
  });

  it("sets HttpOnly SameSite=Lax cookie flags on login and rejects invalid/disabled users", async () => {
    const badRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "admin@slate.local", password: "wrong-password" });
    expect(badRes.status).toBe(401);
    expect(badRes.body.error.code).toBe("INVALID_CREDENTIALS");

    const disabledBadPwRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "disabled@slate.local", password: "wrong-password" });
    expect(disabledBadPwRes.status).toBe(401);

    const disabledRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "disabled@slate.local", password: "ValidPassword-2026!" });
    expect(disabledRes.status).toBe(403);
    expect(disabledRes.body.error.code).toBe("ACCOUNT_DISABLED");

    const okRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "admin@slate.local", password: "ValidPassword-2026!" });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.user.role).toBe("ADMIN");
    expect(okRes.body.data.csrfToken).toBeTruthy();

    const setCookie = extractCookieValue(okRes.headers["set-cookie"], config.sessionCookieName);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");
  });

  it("sets Secure flag on session cookies when cookieSecure is true", async () => {
    const secureConfig = { ...config, cookieSecure: true };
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
        maxAudioUploadBytes: secureConfig.maxAudioUploadBytes,
        maxAudioDurationSeconds: secureConfig.maxAudioDurationSeconds,
        studentAudioPlaybackEnabled: secureConfig.studentAudioPlaybackEnabled,
      },
    );
    const authService = new AuthService(authStore, auditService, {
      sessionSecret: secureConfig.sessionSecret,
      sessionIdleTtlMinutes: secureConfig.sessionIdleTtlMinutes,
      sessionAbsoluteTtlHours: secureConfig.sessionAbsoluteTtlHours,
    });
    const secureApp = createApp({
      config: secureConfig,
      logger: createLogger("silent"),
      authService,
      auditService,
      healthService: new HealthService(healthProbe),
      academicsService,
      lecturesService,
      enableRequestLogging: false,
    });

    const res = await request(secureApp)
      .post("/api/v1/auth/login")
      .send({ email: "admin@slate.local", password: "ValidPassword-2026!" });
    expect(res.status).toBe(200);
    const setCookie = extractCookieValue(res.headers["set-cookie"], secureConfig.sessionCookieName);
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("HttpOnly");
  });

  it("enforces CSRF token and origin validation on state-changing authenticated routes", async () => {
    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "admin@slate.local", password: "ValidPassword-2026!" });
    const cookie = extractCookieValue(loginRes.headers["set-cookie"], config.sessionCookieName);
    const csrfToken = loginRes.body.data.csrfToken as string;

    const missingCsrf = await request(app).post("/api/v1/auth/logout").set("Cookie", cookie);
    expect(missingCsrf.status).toBe(403);
    expect(missingCsrf.body.error.code).toBe("CSRF_INVALID");

    const badOrigin = await request(app)
      .post("/api/v1/auth/logout")
      .set("Cookie", cookie)
      .set("Origin", "https://evil.example")
      .set("X-CSRF-Token", csrfToken);
    expect(badOrigin.status).toBe(403);

    const validLogout = await request(app)
      .post("/api/v1/auth/logout")
      .set("Cookie", cookie)
      .set("Origin", "http://localhost:5173")
      .set("X-CSRF-Token", csrfToken);
    expect(validLogout.status).toBe(204);

    // Revoked session is rejected immediately
    const meAfterLogout = await request(app).get("/api/v1/auth/me").set("Cookie", cookie);
    expect(meAfterLogout.status).toBe(401);
  });

  it("enforces forced password change and rotates session ID upon password update", async () => {
    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "teacher@slate.local", password: "ValidPassword-2026!" });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.user.mustChangePassword).toBe(true);

    const initialCookie = extractCookieValue(
      loginRes.headers["set-cookie"],
      config.sessionCookieName,
    );
    const initialCsrf = loginRes.body.data.csrfToken as string;

    // Even /auth/me works so UI can render ForcePasswordChangePage
    const meRes = await request(app).get("/api/v1/auth/me").set("Cookie", initialCookie);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.csrfToken).toBe(initialCsrf);

    // Changing password rotates session and clears mustChangePassword
    const changeRes = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Cookie", initialCookie)
      .set("X-CSRF-Token", initialCsrf)
      .send({
        currentPassword: "ValidPassword-2026!",
        newPassword: "RotatedTeacherPassword-2026!",
      });
    expect(changeRes.status).toBe(200);
    expect(changeRes.body.data.user.mustChangePassword).toBe(false);

    const rotatedCookie = extractCookieValue(
      changeRes.headers["set-cookie"],
      config.sessionCookieName,
    );
    expect(rotatedCookie).not.toBe(initialCookie);

    // Old session is invalidated
    const staleMe = await request(app).get("/api/v1/auth/me").set("Cookie", initialCookie);
    expect(staleMe.status).toBe(401);

    // New session works
    const newMe = await request(app).get("/api/v1/auth/me").set("Cookie", rotatedCookie);
    expect(newMe.status).toBe(200);
  });

  it("enforces role separation across Admin, Teacher, and Student", async () => {
    const studentLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "student@slate.local", password: "ValidPassword-2026!" });
    const studentCookie = extractCookieValue(
      studentLogin.headers["set-cookie"],
      config.sessionCookieName,
    );

    const unauthHealth = await request(app).get("/api/v1/admin/system/health");
    expect(unauthHealth.status).toBe(401);

    const studentHealth = await request(app)
      .get("/api/v1/admin/system/health")
      .set("Cookie", studentCookie);
    expect(studentHealth.status).toBe(403);

    const studentAudit = await request(app)
      .get("/api/v1/admin/audit-events")
      .set("Cookie", studentCookie);
    expect(studentAudit.status).toBe(403);

    // Teacher completes forced password change then still gets 403 on Admin routes
    const teacherLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "teacher@slate.local", password: "ValidPassword-2026!" });
    const tCookie = extractCookieValue(
      teacherLogin.headers["set-cookie"],
      config.sessionCookieName,
    );
    const tCsrf = teacherLogin.body.data.csrfToken as string;

    // Blocked by PASSWORD_CHANGE_REQUIRED before role check
    const teacherBeforeChange = await request(app)
      .get("/api/v1/admin/audit-events")
      .set("Cookie", tCookie);
    expect(teacherBeforeChange.status).toBe(403);
    expect(teacherBeforeChange.body.error.code).toBe("PASSWORD_CHANGE_REQUIRED");

    const rotatedTeacher = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Cookie", tCookie)
      .set("X-CSRF-Token", tCsrf)
      .send({
        currentPassword: "ValidPassword-2026!",
        newPassword: "TeacherFinalPassword-2026!",
      });
    const tCookie2 = extractCookieValue(
      rotatedTeacher.headers["set-cookie"],
      config.sessionCookieName,
    );

    const teacherAudit = await request(app)
      .get("/api/v1/admin/audit-events")
      .set("Cookie", tCookie2);
    expect(teacherAudit.status).toBe(403);
    expect(teacherAudit.body.error.code).toBe("FORBIDDEN");

    // Admin succeeds
    const adminLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "admin@slate.local", password: "ValidPassword-2026!" });
    const adminCookie = extractCookieValue(
      adminLogin.headers["set-cookie"],
      config.sessionCookieName,
    );

    const adminHealth = await request(app)
      .get("/api/v1/admin/system/health")
      .set("Cookie", adminCookie);
    expect(adminHealth.status).toBe(200);
    expect(adminHealth.body.data.services.postgres.status).toBe("healthy");

    const adminAudit = await request(app)
      .get("/api/v1/admin/audit-events")
      .set("Cookie", adminCookie);
    expect(adminAudit.status).toBe(200);
    expect(adminAudit.body.data.items.length).toBeGreaterThan(0);

    // Ensure no passwords/tokens appear in recorded audit payloads
    const serializedAudit = JSON.stringify(adminAudit.body);
    expect(serializedAudit).not.toContain("ValidPassword-2026!");
    expect(serializedAudit).not.toContain("TeacherFinalPassword-2026!");
  });

  it("rate limits repeated login attempts with 429 RATE_LIMITED", async () => {
    const tightConfig = { ...config, loginRateLimitMax: 3 };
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
        maxAudioUploadBytes: tightConfig.maxAudioUploadBytes,
        maxAudioDurationSeconds: tightConfig.maxAudioDurationSeconds,
        studentAudioPlaybackEnabled: tightConfig.studentAudioPlaybackEnabled,
      },
    );
    const authService = new AuthService(authStore, auditService, {
      sessionSecret: tightConfig.sessionSecret,
      sessionIdleTtlMinutes: tightConfig.sessionIdleTtlMinutes,
      sessionAbsoluteTtlHours: tightConfig.sessionAbsoluteTtlHours,
    });
    const limitedApp = createApp({
      config: tightConfig,
      logger: createLogger("silent"),
      authService,
      auditService,
      healthService: new HealthService(healthProbe),
      academicsService,
      lecturesService,
      enableRequestLogging: false,
    });

    for (let i = 0; i < 3; i += 1) {
      const res = await request(limitedApp)
        .post("/api/v1/auth/login")
        .send({ email: "admin@slate.local", password: "wrong" });
      expect(res.status).toBe(401);
    }

    const fourth = await request(limitedApp)
      .post("/api/v1/auth/login")
      .send({ email: "admin@slate.local", password: "wrong" });
    expect(fourth.status).toBe(429);
    expect(fourth.body.error.code).toBe("RATE_LIMITED");
  });
});
