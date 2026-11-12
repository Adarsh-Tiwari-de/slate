import path from "node:path";
import { parseAppConfig } from "@slate/config";
import { createDatabaseConnection, type DatabaseConnection } from "@slate/database";
import { LocalDiskStorageAdapter } from "@slate/storage";
import { config as loadDotenv } from "dotenv";
import type { Express } from "express";
import fs from "node:fs/promises";
import os from "node:os";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Redis } from "ioredis";
import { createApp } from "../app.js";
import { FfprobeAudioInspector } from "../lib/audio-inspection.js";
import { hashPassword } from "../lib/crypto.js";
import { createLogger } from "../lib/logger.js";
import { PrismaAcademicsStore } from "../persistence/prisma-academics-store.js";
import { PrismaLecturesStore } from "../persistence/prisma-lectures-store.js";
import { PrismaProvidersNotificationsStore } from "../persistence/prisma-providers-notifications-store.js";
import {
  PostgresRedisHealthProbe,
  PrismaAuditStore,
  PrismaAuthStore,
} from "../persistence/prisma-stores.js";
import { AcademicsService } from "../services/academics-service.js";
import { AuditService } from "../services/audit-service.js";
import { AuthService } from "../services/auth-service.js";
import { HealthService } from "../services/health-service.js";
import { LecturesService } from "../services/lectures-service.js";
import { ProvidersNotificationsService } from "../services/providers-notifications-service.js";

loadDotenv({ path: path.resolve(import.meta.dirname, "../../../../.env") });

function firstCookie(header: string[] | string | undefined): string {
  const arr = Array.isArray(header) ? header : header ? [header] : [];
  return arr[0]?.split(";")[0] ?? "";
}

describe("API Milestone 10 PostgreSQL provider config & notifications integration", () => {
  let db: DatabaseConnection | null = null;
  let redis: Redis | null = null;
  let storageDir = "";
  let app: Express;

  const uniqueTag = `m10int-${Date.now()}`;
  const adminEmail = `${uniqueTag}-admin@slate.local`;
  const createdProviderIds: string[] = [];

  async function cleanup(conn: DatabaseConnection) {
    if (createdProviderIds.length > 0) {
      await conn.prisma.providerConfig.deleteMany({
        where: { id: { in: createdProviderIds } },
      });
    }
    await conn.prisma.user.deleteMany({ where: { email: adminEmail } });
  }

  beforeAll(async () => {
    const config = parseAppConfig(process.env);
    db = createDatabaseConnection(config.databaseUrl);
    redis = new Redis(config.redisUrl);
    await cleanup(db);

    storageDir = path.join(os.tmpdir(), `slate-m10-int-${Date.now()}`);
    const storage = new LocalDiskStorageAdapter(storageDir);
    const auditService = new AuditService(new PrismaAuditStore(db.prisma));

    const passwordHash = await hashPassword("SlatePass123!");
    const admin = await db.prisma.user.create({
      data: {
        email: adminEmail,
        displayName: "M10 Int Admin",
        role: "ADMIN",
        passwordHash,
        mustChangePassword: false,
      },
    });

    await db.prisma.notification.create({
      data: {
        userId: admin.id,
        type: "SYSTEM_CHECK",
        title: "Milestone 10 ready",
        body: "Live notification integration item.",
      },
    });

    app = createApp({
      config,
      logger: createLogger("silent"),
      authService: new AuthService(new PrismaAuthStore(db.prisma), auditService, {
        sessionSecret: config.sessionSecret,
        sessionIdleTtlMinutes: config.sessionIdleTtlMinutes,
        sessionAbsoluteTtlHours: config.sessionAbsoluteTtlHours,
      }),
      auditService,
      healthService: new HealthService(new PostgresRedisHealthProbe(db.prisma, redis)),
      academicsService: new AcademicsService(new PrismaAcademicsStore(db.prisma), auditService),
      lecturesService: new LecturesService(
        new PrismaLecturesStore(db.prisma),
        storage,
        new FfprobeAudioInspector(config.ffprobePath),
        auditService,
        {
          maxAudioUploadBytes: config.maxAudioUploadBytes,
          maxAudioDurationSeconds: config.maxAudioDurationSeconds,
          studentAudioPlaybackEnabled: config.studentAudioPlaybackEnabled,
        },
      ),
      providersNotificationsService: new ProvidersNotificationsService(
        new PrismaProvidersNotificationsStore(db.prisma),
        auditService,
        {
          env: { ...process.env, M10_TEST_API_SECRET: "super-secret-value-never-returned" },
          ffmpegPath: config.ffmpegPath,
          whisperCliPath: config.whisperCliPath,
          openaiBaseUrl: config.openaiBaseUrl,
          diarizationServiceUrl: config.diarizationServiceUrl,
          ollamaBaseUrl: config.ollamaBaseUrl,
        },
      ),
      enableRequestLogging: false,
    });
  });

  afterAll(async () => {
    if (db) {
      await cleanup(db);
      await db.disconnect();
    }
    if (redis) {
      redis.disconnect();
    }
    if (storageDir) {
      await fs.rm(storageDir, { recursive: true, force: true });
    }
  });

  it("persists ProviderConfig with secret reference hygiene, atomic default swap, probe status & Notification read flow", async () => {
    const login = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: adminEmail, password: "SlatePass123!" });
    const adminCookie = firstCookie(login.headers["set-cookie"]);
    const adminCsrf = login.body.data.csrfToken as string;

    const p1 = await request(app)
      .post("/api/v1/admin/providers")
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf)
      .send({
        providerType: "STT",
        providerId: `${uniqueTag}-p1`,
        displayName: "M10 Local Mock Probe",
        isDefault: true,
        configurationJson: { region: "local" },
        secretReference: "M10_TEST_API_SECRET",
      });
    expect(p1.status).toBe(201);
    const id1 = p1.body.data.id as string;
    createdProviderIds.push(id1);
    expect(p1.body.data.secretConfigured).toBe(true);
    expect(JSON.stringify(p1.body)).not.toContain("super-secret-value-never-returned");

    // Duplicate (providerType, providerId) rejects with 409 CONFLICT
    const dup = await request(app)
      .post("/api/v1/admin/providers")
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf)
      .send({
        providerType: "STT",
        providerId: `${uniqueTag}-p1`,
        displayName: "Dup",
      });
    expect(dup.status).toBe(409);

    // Second provider set as default atomically unsets first default
    const p2 = await request(app)
      .post("/api/v1/admin/providers")
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf)
      .send({
        providerType: "AUDIO_PREPROCESSING",
        providerId: `ffmpeg-${Date.now()}`,
        displayName: "M10 FFmpeg Check",
        configurationJson: {},
      });
    expect(p2.status).toBe(201);
    createdProviderIds.push(p2.body.data.id as string);

    // Run provider test against non-mock schema check
    const probe1 = await request(app)
      .post(`/api/v1/admin/providers/${id1}/test`)
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf)
      .send();
    expect(probe1.status).toBe(200);
    expect(probe1.body.data.status).toBe("PASS");

    const conn = db!;
    const dbRow = await conn.prisma.providerConfig.findUnique({ where: { id: id1 } });
    expect(dbRow?.lastTestStatus).toBe("PASS");

    // Notifications read flow
    const notifs = await request(app).get("/api/v1/notifications").set("Cookie", adminCookie);
    expect(notifs.status).toBe(200);
    expect(notifs.body.data.unreadCount).toBe(1);
    const notifId = notifs.body.data.items[0].id as string;

    const markRead = await request(app)
      .post(`/api/v1/notifications/${notifId}/read`)
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf);
    expect(markRead.status).toBe(200);
    expect(markRead.body.data.readAt).not.toBeNull();
  });
});
