import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { parseAppConfig } from "@slate/config";
import { createDatabaseConnection, type DatabaseConnection } from "@slate/database";
import { LocalDiskStorageAdapter } from "@slate/storage";
import { config as loadDotenv } from "dotenv";
import { Redis } from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { FfprobeAudioInspector } from "../lib/audio-inspection.js";
import { hashPassword } from "../lib/crypto.js";
import { createLogger } from "../lib/logger.js";
import { PrismaAcademicsStore } from "../persistence/prisma-academics-store.js";
import { PrismaLecturesStore } from "../persistence/prisma-lectures-store.js";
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

function firstCookie(header: string | string[] | undefined): string {
  if (Array.isArray(header)) {
    return header[0] ?? "";
  }
  return header ?? "";
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadDotenv({ path: path.resolve(__dirname, "../../../../.env") });

describe("API Milestone 0 & 1 PostgreSQL + Redis integration", () => {
  let db: DatabaseConnection | null = null;
  let redis: Redis | null = null;
  let app: ReturnType<typeof createApp>;

  const testEmails = ["int-admin@slate.local", "int-student@slate.local"];

  beforeAll(async () => {
    const config = parseAppConfig(process.env);
    db = createDatabaseConnection(config.databaseUrl);
    redis = new Redis(config.redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 2000,
      retryStrategy: () => null,
    });

    const auditStore = new PrismaAuditStore(db.prisma);
    const authStore = new PrismaAuthStore(db.prisma);
    const auditService = new AuditService(auditStore);
    const academicsService = new AcademicsService(
      new PrismaAcademicsStore(db.prisma),
      auditService,
    );
    const lecturesService = new LecturesService(
      new PrismaLecturesStore(db.prisma),
      new LocalDiskStorageAdapter(path.join(os.tmpdir(), "slate-int1-storage")),
      new FfprobeAudioInspector(config.ffprobePath),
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
    const healthService = new HealthService(new PostgresRedisHealthProbe(db.prisma, redis));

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

    await db.prisma.$queryRaw`SELECT 1`;
    await redis.connect();
    expect(await redis.ping()).toBe("PONG");

    await db.prisma.user.deleteMany({
      where: { email: { in: testEmails } },
    });

    const hash = await hashPassword("IntegrationPass-2026!");
    await db.prisma.user.createMany({
      data: [
        {
          email: "int-admin@slate.local",
          displayName: "Integration Admin",
          passwordHash: hash,
          role: "ADMIN",
          status: "ACTIVE",
          mustChangePassword: true,
        },
        {
          email: "int-student@slate.local",
          displayName: "Integration Student",
          passwordHash: hash,
          role: "STUDENT",
          status: "ACTIVE",
          mustChangePassword: false,
        },
      ],
    });
  });

  afterAll(async () => {
    if (db) {
      await db.prisma.user
        .deleteMany({
          where: { email: { in: testEmails } },
        })
        .catch(() => {});
    }
    if (redis) {
      redis.disconnect();
    }
    if (db) {
      await db.disconnect();
    }
  });

  it("verifies PostgreSQL + Redis readiness and enforces end-to-end session, password rotation, audit log, and RBAC", async () => {
    const healthRes = await request(app).get("/api/v1/health");
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.data.status).toBe("ok");

    const adminLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "int-admin@slate.local", password: "IntegrationPass-2026!" });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.data.user.mustChangePassword).toBe(true);

    const cookie1 = firstCookie(adminLogin.headers["set-cookie"]);
    const csrf1 = adminLogin.body.data.csrfToken as string;

    const blockedRes = await request(app).get("/api/v1/admin/system/health").set("Cookie", cookie1);
    expect(blockedRes.status).toBe(403);
    expect(blockedRes.body.error.code).toBe("PASSWORD_CHANGE_REQUIRED");

    const changeRes = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Cookie", cookie1)
      .set("X-CSRF-Token", csrf1)
      .send({
        currentPassword: "IntegrationPass-2026!",
        newPassword: "RotatedIntegrationPass-2026!",
      });
    expect(changeRes.status).toBe(200);
    const cookie2 = firstCookie(changeRes.headers["set-cookie"]);

    const staleMe = await request(app).get("/api/v1/auth/me").set("Cookie", cookie1);
    expect(staleMe.status).toBe(401);

    const adminHealth = await request(app)
      .get("/api/v1/admin/system/health")
      .set("Cookie", cookie2);
    expect(adminHealth.status).toBe(200);
    expect(adminHealth.body.data.services.postgres.status).toBe("healthy");
    expect(adminHealth.body.data.services.redis.status).toBe("healthy");

    const auditRes = await request(app).get("/api/v1/admin/audit-events").set("Cookie", cookie2);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.data.items.length).toBeGreaterThan(0);

    const studentLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "int-student@slate.local", password: "IntegrationPass-2026!" });
    const studentCookie = firstCookie(studentLogin.headers["set-cookie"]);

    const forbiddenAudit = await request(app)
      .get("/api/v1/admin/audit-events")
      .set("Cookie", studentCookie);
    expect(forbiddenAudit.status).toBe(403);
  });
});
