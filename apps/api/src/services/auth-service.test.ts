import { describe, expect, it } from "vitest";
import { hashPassword } from "../lib/crypto.js";
import { AuditService } from "./audit-service.js";
import { AuthService } from "./auth-service.js";
import { TestAuditStore, TestAuthStore } from "../test/in-memory-test-doubles.js";

describe("AuthService session expiry and security invariants", () => {
  it("rejects idle-expired and absolute-expired sessions", async () => {
    let currentNow = new Date("2026-11-13T00:00:00.000Z");
    const authStore = new TestAuthStore();
    const auditStore = new TestAuditStore();
    const audit = new AuditService(auditStore);
    const service = new AuthService(
      authStore,
      audit,
      {
        sessionSecret: "unit-test-session-secret-minimum-32-chars",
        sessionIdleTtlMinutes: 30,
        sessionAbsoluteTtlHours: 2,
      },
      () => currentNow,
    );

    const passwordHash = await hashPassword("TeacherSecret-2026!");
    authStore.seedUser({
      id: "00000000-0000-4000-8000-000000000099",
      email: "teacher@slate.local",
      displayName: "Teacher",
      passwordHash,
      role: "TEACHER",
      status: "ACTIVE",
      mustChangePassword: false,
      lastLoginAt: null,
    });

    const login = await service.login(
      { email: "teacher@slate.local", password: "TeacherSecret-2026!" },
      { requestId: "req-1", ipAddress: "127.0.0.1", userAgent: "vitest" },
    );

    // Active within idle window
    currentNow = new Date("2026-11-13T00:20:00.000Z");
    expect(await service.resolveSession(login.sessionToken)).not.toBeNull();

    // Idle window extended by activity to 00:50; expired at 01:00
    currentNow = new Date("2026-11-13T01:00:00.000Z");
    expect(await service.resolveSession(login.sessionToken)).toBeNull();
  });

  it("caps idle sliding window at absolute expiration deadline", async () => {
    let currentNow = new Date("2026-11-13T00:00:00.000Z");
    const authStore = new TestAuthStore();
    const auditStore = new TestAuditStore();
    const service = new AuthService(
      authStore,
      new AuditService(auditStore),
      {
        sessionSecret: "unit-test-session-secret-minimum-32-chars",
        sessionIdleTtlMinutes: 60,
        sessionAbsoluteTtlHours: 1,
      },
      () => currentNow,
    );

    const passwordHash = await hashPassword("AdminSecret-2026!");
    authStore.seedUser({
      id: "00000000-0000-4000-8000-000000000098",
      email: "admin@slate.local",
      displayName: "Admin",
      passwordHash,
      role: "ADMIN",
      status: "ACTIVE",
      mustChangePassword: false,
      lastLoginAt: null,
    });

    const login = await service.login(
      { email: "admin@slate.local", password: "AdminSecret-2026!" },
      { requestId: "req-2", ipAddress: null, userAgent: null },
    );

    currentNow = new Date("2026-11-13T00:45:00.000Z");
    expect(await service.resolveSession(login.sessionToken)).not.toBeNull();

    // Even after activity at 00:45, absolute deadline at 01:00 terminates the session
    currentNow = new Date("2026-11-13T01:00:00.000Z");
    expect(await service.resolveSession(login.sessionToken)).toBeNull();
  });
});
