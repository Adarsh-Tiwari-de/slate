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
  if (Array.isArray(header)) return header[0] ?? "";
  return header ?? "";
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadDotenv({ path: path.resolve(__dirname, "../../../../.env") });

describe("API Milestone 2 PostgreSQL academic administration integration", () => {
  let db: DatabaseConnection | null = null;
  let redis: Redis | null = null;
  let app: ReturnType<typeof createApp>;

  const testEmails = [
    "int2-admin@slate.local",
    "int2-teacher@slate.local",
    "int2-student@slate.local",
  ];
  const testCourseCode = "INT2-CS50";

  async function cleanupTestData(connection: DatabaseConnection) {
    const existingCourse = await connection.prisma.course.findUnique({
      where: { code: testCourseCode },
    });
    if (existingCourse) {
      const semesters = await connection.prisma.semester.findMany({
        where: { courseId: existingCourse.id },
        select: { id: true },
      });
      const semIds = semesters.map((s) => s.id);
      if (semIds.length > 0) {
        await connection.prisma.studentEnrollment.deleteMany({
          where: { semesterId: { in: semIds } },
        });
        const subjects = await connection.prisma.subject.findMany({
          where: { semesterId: { in: semIds } },
          select: { id: true },
        });
        const subjIds = subjects.map((s) => s.id);
        if (subjIds.length > 0) {
          await connection.prisma.teacherAssignment.deleteMany({
            where: { subjectId: { in: subjIds } },
          });
          await connection.prisma.subject.deleteMany({
            where: { id: { in: subjIds } },
          });
        }
        await connection.prisma.semester.deleteMany({
          where: { id: { in: semIds } },
        });
      }
      await connection.prisma.course.delete({
        where: { id: existingCourse.id },
      });
    }
    await connection.prisma.user.deleteMany({
      where: { email: { in: testEmails } },
    });
  }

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
      new LocalDiskStorageAdapter(path.join(os.tmpdir(), "slate-int2-storage")),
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

    await cleanupTestData(db);
    const adminHash = await hashPassword("Int2AdminPass-2026!");
    await db.prisma.user.create({
      data: {
        email: "int2-admin@slate.local",
        displayName: "Int2 Admin",
        passwordHash: adminHash,
        role: "ADMIN",
        status: "ACTIVE",
        mustChangePassword: false,
      },
    });
  });

  afterAll(async () => {
    if (db) {
      await cleanupTestData(db).catch(() => {});
    }
    if (redis) {
      redis.disconnect();
    }
    if (db) {
      await db.disconnect();
    }
  });

  it("persists Course -> Semester -> Subject hierarchy, enforces partial enrollment uniqueness, and filters scoped subjects", async () => {
    const adminLogin = await request(app).post("/api/v1/auth/login").send({
      email: "int2-admin@slate.local",
      password: "Int2AdminPass-2026!",
    });
    expect(adminLogin.status).toBe(200);
    const adminCookie = firstCookie(adminLogin.headers["set-cookie"]);
    const adminCsrf = adminLogin.body.data.csrfToken as string;

    const teacherRes = await request(app)
      .post("/api/v1/admin/users")
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf)
      .send({
        email: "int2-teacher@slate.local",
        displayName: "Int2 Teacher",
        role: "TEACHER",
        status: "ACTIVE",
        temporaryPassword: "Int2TempTeacher-2026!",
      });
    expect(teacherRes.status).toBe(201);
    const teacherId = teacherRes.body.data.id as string;

    const studentRes = await request(app)
      .post("/api/v1/admin/users")
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf)
      .send({
        email: "int2-student@slate.local",
        displayName: "Int2 Student",
        role: "STUDENT",
        status: "ACTIVE",
        temporaryPassword: "Int2TempStudent-2026!",
      });
    expect(studentRes.status).toBe(201);
    const studentId = studentRes.body.data.id as string;

    const courseRes = await request(app)
      .post("/api/v1/admin/courses")
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf)
      .send({ code: testCourseCode, title: "Intro CS" });
    expect(courseRes.status).toBe(201);
    const courseId = courseRes.body.data.id as string;

    const semRes = await request(app)
      .post("/api/v1/admin/semesters")
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf)
      .send({
        courseId,
        code: "2026-S1",
        name: "Semester 1",
        startsAt: "2026-08-01T00:00:00.000Z",
        endsAt: "2026-12-15T00:00:00.000Z",
        isActive: true,
      });
    expect(semRes.status).toBe(201);
    const semesterId = semRes.body.data.id as string;

    const subjRes = await request(app)
      .post("/api/v1/admin/subjects")
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf)
      .send({ semesterId, code: "SYS101", title: "Systems Engineering" });
    expect(subjRes.status).toBe(201);
    const subjectId = subjRes.body.data.id as string;

    const assignRes = await request(app)
      .post(`/api/v1/admin/users/${teacherId}/assignments`)
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf)
      .send({ subjectId });
    expect(assignRes.status).toBe(201);

    // Semester-wide enrollment (subjectId null) + partial unique index guard in Postgres
    const enrollRes = await request(app)
      .post(`/api/v1/admin/students/${studentId}/enrollments`)
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf)
      .send({ semesterId, status: "ACTIVE" });
    expect(enrollRes.status).toBe(201);

    const dupEnrollRes = await request(app)
      .post(`/api/v1/admin/students/${studentId}/enrollments`)
      .set("Cookie", adminCookie)
      .set("X-CSRF-Token", adminCsrf)
      .send({ semesterId, status: "ACTIVE" });
    expect(dupEnrollRes.status).toBe(409);

    // Student activates account and checks semester-wide enrollment exposes SYS101
    const sLogin = await request(app).post("/api/v1/auth/login").send({
      email: "int2-student@slate.local",
      password: "Int2TempStudent-2026!",
    });
    const sRotate = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Cookie", firstCookie(sLogin.headers["set-cookie"]))
      .set("X-CSRF-Token", sLogin.body.data.csrfToken as string)
      .send({
        currentPassword: "Int2TempStudent-2026!",
        newPassword: "Int2RealStudent-2026!",
      });
    const studentCookie = firstCookie(sRotate.headers["set-cookie"]);

    const scopedRes = await request(app)
      .get("/api/v1/academics/my-subjects")
      .set("Cookie", studentCookie);
    expect(scopedRes.status).toBe(200);
    expect(scopedRes.body.data.items).toHaveLength(1);
    expect(scopedRes.body.data.items[0].subjectCode).toBe("SYS101");
  });
});
