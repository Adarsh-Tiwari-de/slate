import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { parseAppConfig } from "@slate/config";
import type {
  CreateProviderConfigRequest,
  NotificationDto,
  UpdateProviderConfigRequest,
} from "@slate/contracts";
import { createApp } from "../app.js";
import { createLogger } from "../lib/logger.js";
import { AcademicsService } from "../services/academics-service.js";
import { AuditService } from "../services/audit-service.js";
import { AuthService } from "../services/auth-service.js";
import { HealthService } from "../services/health-service.js";
import { LecturesService } from "../services/lectures-service.js";
import {
  ProvidersNotificationsService,
  type ProvidersNotificationsStore,
  type StoredProviderConfigRecord,
} from "../services/providers-notifications-service.js";
import {
  InMemoryStorageAdapter,
  StubAudioInspector,
  TestAcademicsStore,
  TestAuditStore,
  TestAuthStore,
  TestHealthProbe,
  TestLecturesStore,
} from "./in-memory-test-doubles.js";

class InMemoryProvidersNotificationsStore implements ProvidersNotificationsStore {
  public readonly providers = new Map<string, StoredProviderConfigRecord>();
  public readonly notifications = new Map<string, { userId: string; dto: NotificationDto }>();

  async listProviders(): Promise<StoredProviderConfigRecord[]> {
    return [...this.providers.values()];
  }

  async findProviderById(id: string): Promise<StoredProviderConfigRecord | null> {
    return this.providers.get(id) ?? null;
  }

  async createProvider(input: CreateProviderConfigRequest): Promise<StoredProviderConfigRecord> {
    if (input.isDefault) {
      for (const item of this.providers.values()) {
        if (item.providerType === input.providerType) {
          item.isDefault = false;
        }
      }
    }
    const now = new Date();
    const record: StoredProviderConfigRecord = {
      id: crypto.randomUUID(),
      providerType: input.providerType,
      providerId: input.providerId,
      displayName: input.displayName,
      isEnabled: input.isEnabled ?? true,
      isDefault: input.isDefault ?? false,
      configurationJson: input.configurationJson ?? {},
      secretReference: input.secretReference ?? null,
      lastTestedAt: null,
      lastTestStatus: null,
      lastTestMessage: null,
      createdAt: now,
      updatedAt: now,
    };
    this.providers.set(record.id, record);
    return record;
  }

  async updateProvider(
    id: string,
    input: UpdateProviderConfigRequest,
  ): Promise<StoredProviderConfigRecord | null> {
    const existing = this.providers.get(id);
    if (!existing) return null;
    if (input.isDefault === true) {
      for (const item of this.providers.values()) {
        if (item.providerType === existing.providerType && item.id !== id) {
          item.isDefault = false;
        }
      }
    }
    const updated: StoredProviderConfigRecord = {
      ...existing,
      displayName: input.displayName ?? existing.displayName,
      isEnabled: input.isEnabled ?? existing.isEnabled,
      isDefault: input.isDefault ?? existing.isDefault,
      configurationJson: input.configurationJson ?? existing.configurationJson,
      secretReference:
        input.secretReference !== undefined ? input.secretReference : existing.secretReference,
      updatedAt: new Date(),
    };
    this.providers.set(id, updated);
    return updated;
  }

  async recordProviderTestResult(input: {
    id: string;
    testedAt: Date;
    status: "PASS" | "FAIL";
    message: string;
  }): Promise<StoredProviderConfigRecord | null> {
    const existing = this.providers.get(input.id);
    if (!existing) return null;
    const updated: StoredProviderConfigRecord = {
      ...existing,
      lastTestedAt: input.testedAt,
      lastTestStatus: input.status,
      lastTestMessage: input.message,
      updatedAt: new Date(),
    };
    this.providers.set(input.id, updated);
    return updated;
  }

  async listNotificationsForUser(
    userId: string,
    options?: { unreadOnly?: boolean; limit?: number },
  ): Promise<{ items: NotificationDto[]; unreadCount: number }> {
    const allForUser = [...this.notifications.values()]
      .filter((n) => n.userId === userId)
      .map((n) => n.dto);
    const unreadCount = allForUser.filter((n) => n.readAt === null).length;
    const filtered = options?.unreadOnly ? allForUser.filter((n) => n.readAt === null) : allForUser;
    return {
      items: filtered.slice(0, options?.limit ?? 50),
      unreadCount,
    };
  }

  async markNotificationRead(
    userId: string,
    notificationId: string,
    readAt: Date,
  ): Promise<NotificationDto | null> {
    const entry = this.notifications.get(notificationId);
    if (!entry || entry.userId !== userId) return null;
    entry.dto = { ...entry.dto, readAt: entry.dto.readAt ?? readAt.toISOString() };
    return entry.dto;
  }

  async markAllNotificationsRead(userId: string, readAt: Date): Promise<number> {
    let count = 0;
    for (const entry of this.notifications.values()) {
      if (entry.userId === userId && entry.dto.readAt === null) {
        entry.dto = { ...entry.dto, readAt: readAt.toISOString() };
        count += 1;
      }
    }
    return count;
  }
}

function firstCookie(header: string[] | string | undefined): string {
  const arr = Array.isArray(header) ? header : header ? [header] : [];
  return arr[0]!.split(";")[0]!;
}

describe("Milestone 10 Admin provider config, secret hygiene & notifications routes", () => {
  let app: Express;
  let store: InMemoryProvidersNotificationsStore;
  let auditStore: TestAuditStore;
  let adminCookie = "";
  let adminCsrf = "";
  let teacherCookie = "";
  let teacherCsrf = "";
  let studentCookie = "";
  const teacherId = "00000000-0000-4000-8000-000000000021";
  const adminId = "00000000-0000-4000-8000-000000000020";
  const studentId = "00000000-0000-4000-8000-000000000022";

  const SUPER_SECRET_VALUE = "sk-live-do-not-leak-this-secret-value-999";

  beforeEach(async () => {
    const logger = createLogger("silent");
    const authStore = new TestAuthStore();
    const academicsStore = new TestAcademicsStore(authStore);
    auditStore = new TestAuditStore();
    const lecturesStore = new TestLecturesStore(authStore, academicsStore);
    const storage = new InMemoryStorageAdapter();
    store = new InMemoryProvidersNotificationsStore();

    const hash = await argon2.hash("SlatePass123!", { type: argon2.argon2id });
    for (const [id, email, name, role] of [
      [adminId, "admin10@slate.local", "Admin Ten", "ADMIN"],
      [teacherId, "teacher10@slate.local", "Teacher Ten", "TEACHER"],
      [studentId, "student10@slate.local", "Student Ten", "STUDENT"],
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

    const config = parseAppConfig({
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://slate:slate@localhost:5432/slate",
      REDIS_URL: "redis://localhost:6379",
      SESSION_SECRET: "unit-test-session-secret-at-least-32-chars!!",
    });
    const auditService = new AuditService(auditStore);
    const pns = new ProvidersNotificationsService(store, auditService, {
      env: { TEST_OPENAI_KEY: SUPER_SECRET_VALUE },
      ffmpegPath: "ffmpeg",
      whisperCliPath: "whisper-cli",
      openaiBaseUrl: "https://api.openai.com/v1",
      ollamaBaseUrl: "http://127.0.0.1:11434",
      probeUrl: async (url) => {
        if (url.includes("unreachable")) {
          throw new Error(`Authorization: Bearer ${SUPER_SECRET_VALUE}`);
        }
        return { ok: true, status: 200 };
      },
      probeBinary: async () => "ffmpeg version 9.0.2",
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
          maxAudioUploadBytes: config.maxAudioUploadBytes,
          maxAudioDurationSeconds: config.maxAudioDurationSeconds,
          studentAudioPlaybackEnabled: false,
        },
      ),
      providersNotificationsService: pns,
      enableRequestLogging: false,
    });

    const aLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "admin10@slate.local", password: "SlatePass123!" });
    adminCookie = firstCookie(aLogin.headers["set-cookie"]);
    adminCsrf = aLogin.body.data.csrfToken as string;

    const tLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "teacher10@slate.local", password: "SlatePass123!" });
    teacherCookie = firstCookie(tLogin.headers["set-cookie"]);
    teacherCsrf = tLogin.body.data.csrfToken as string;

    const sLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "student10@slate.local", password: "SlatePass123!" });
    studentCookie = firstCookie(sLogin.headers["set-cookie"]);
  });

  it("blocks non-admins, rejects raw secrets, and runs sanitized provider probes without credential leaks", async () => {
    expect(
      (await request(app).get("/api/v1/admin/providers").set("Cookie", teacherCookie)).status,
    ).toBe(403);
    expect(
      (await request(app).get("/api/v1/admin/providers").set("Cookie", studentCookie)).status,
    ).toBe(403);

    // Rejects putting secret value inside secretReference
    const badSecretRef = await request(app)
      .post("/api/v1/admin/providers")
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf)
      .send({
        providerType: "STT",
        providerId: "openai",
        displayName: "OpenAI STT",
        secretReference: SUPER_SECRET_VALUE,
      });
    expect(badSecretRef.status).toBe(400);

    // Rejects secret-named fields in configurationJson
    const badConfigField = await request(app)
      .post("/api/v1/admin/providers")
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf)
      .send({
        providerType: "STT",
        providerId: "openai",
        displayName: "OpenAI STT",
        configurationJson: { apiKey: SUPER_SECRET_VALUE },
      });
    expect(badConfigField.status).toBe(400);

    // Creates provider using env key reference only
    const createOk = await request(app)
      .post("/api/v1/admin/providers")
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf)
      .send({
        providerType: "STT",
        providerId: "openai",
        displayName: "OpenAI Cloud STT",
        isDefault: true,
        configurationJson: { baseUrl: "https://unreachable.example/v1", model: "whisper-1" },
        secretReference: "TEST_OPENAI_KEY",
      });
    expect(createOk.status).toBe(201);
    expect(createOk.body.data.secretReference).toBe("TEST_OPENAI_KEY");
    expect(createOk.body.data.secretConfigured).toBe(true);
    expect(JSON.stringify(createOk.body)).not.toContain(SUPER_SECRET_VALUE);

    // Provider test failure never leaks underlying Authorization header/secret
    const providerId = createOk.body.data.id as string;
    const testFail = await request(app)
      .post(`/api/v1/admin/providers/${providerId}/test`)
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf)
      .send();
    expect(testFail.status).toBe(200);
    expect(testFail.body.data.status).toBe("FAIL");
    expect(JSON.stringify(testFail.body)).not.toContain(SUPER_SECRET_VALUE);

    // Updating baseUrl to healthy endpoint passes cleanly
    await request(app)
      .patch(`/api/v1/admin/providers/${providerId}`)
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf)
      .send({
        configurationJson: { baseUrl: "https://api.openai.com/v1", model: "whisper-1" },
      });

    const testPass = await request(app)
      .post(`/api/v1/admin/providers/${providerId}/test`)
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf)
      .send();
    expect(testPass.status).toBe(200);
    expect(testPass.body.data.status).toBe("PASS");

    const listRes = await request(app).get("/api/v1/admin/providers").set("Cookie", adminCookie);
    expect(listRes.status).toBe(200);
    expect(JSON.stringify(listRes.body)).not.toContain(SUPER_SECRET_VALUE);
    expect(JSON.stringify(auditStore.events)).not.toContain(SUPER_SECRET_VALUE);
  });

  it("scopes notifications strictly per user and marks read / read-all cleanly", async () => {
    const teacherNotifId = "22222222-2222-4000-8000-000000000001";
    const adminNotifId = "22222222-2222-4000-8000-000000000002";

    store.notifications.set(teacherNotifId, {
      userId: teacherId,
      dto: {
        id: teacherNotifId,
        type: "PROCESSING_READY",
        title: "Lecture ready for review",
        body: "Transcript & notes completed.",
        resourceType: "lecture",
        resourceId: "33333333-3333-4000-8000-000000000001",
        readAt: null,
        createdAt: "2026-11-13T00:00:00.000Z",
      },
    });
    store.notifications.set(adminNotifId, {
      userId: adminId,
      dto: {
        id: adminNotifId,
        type: "SYSTEM_ALERT",
        title: "Admin notice",
        body: "Admin only notification",
        resourceType: null,
        resourceId: null,
        readAt: null,
        createdAt: "2026-11-13T00:00:00.000Z",
      },
    });

    const tList = await request(app).get("/api/v1/notifications").set("Cookie", teacherCookie);
    expect(tList.status).toBe(200);
    expect(tList.body.data.unreadCount).toBe(1);
    expect(tList.body.data.items).toHaveLength(1);

    // Teacher cannot read/mark Admin's notification (404)
    const crossRead = await request(app)
      .post(`/api/v1/notifications/${adminNotifId}/read`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf);
    expect(crossRead.status).toBe(404);

    // Teacher marks own notification read
    const readOne = await request(app)
      .post(`/api/v1/notifications/${teacherNotifId}/read`)
      .set("Cookie", teacherCookie)
      .set("X-CSRF-Token", teacherCsrf);
    expect(readOne.status).toBe(200);
    expect(readOne.body.data.readAt).not.toBeNull();

    const readAll = await request(app)
      .post("/api/v1/notifications/read-all")
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf);
    expect(readAll.status).toBe(200);
    expect(readAll.body.data.updatedCount).toBe(1);
  });
});
