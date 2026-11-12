import type { AuditEventsListData, AuditEventsQuery } from "@slate/contracts";
import type { Prisma, PrismaClient } from "@slate/database";
import type { Redis } from "ioredis";
import type { AuditStore, RecordAuditEventInput } from "../services/audit-service.js";
import type {
  AuthStore,
  CreateSessionInput,
  StoredSessionWithUser,
  StoredUserRecord,
} from "../services/auth-service.js";
import type { HealthProbe, ProbeResult } from "../services/health-service.js";

function toStoredUserRecord(row: {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  role: "ADMIN" | "TEACHER" | "STUDENT";
  status: "ACTIVE" | "INVITED" | "DISABLED";
  mustChangePassword: boolean;
  lastLoginAt: Date | null;
}): StoredUserRecord {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    passwordHash: row.passwordHash,
    role: row.role,
    status: row.status,
    mustChangePassword: row.mustChangePassword,
    lastLoginAt: row.lastLoginAt,
  };
}

export class PrismaAuthStore implements AuthStore {
  constructor(private readonly prisma: PrismaClient) {}

  async findUserByEmail(email: string): Promise<StoredUserRecord | null> {
    const row = await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });
    return row ? toStoredUserRecord(row) : null;
  }

  async findUserById(userId: string): Promise<StoredUserRecord | null> {
    const row = await this.prisma.user.findUnique({
      where: { id: userId },
    });
    return row ? toStoredUserRecord(row) : null;
  }

  async createSessionAndMarkLogin(params: {
    session: CreateSessionInput;
    loginAt: Date;
    activateInvited: boolean;
  }): Promise<StoredUserRecord> {
    const updatedUser = await this.prisma.$transaction(async (tx) => {
      await tx.session.create({
        data: {
          id: params.session.id,
          userId: params.session.userId,
          tokenHash: params.session.tokenHash,
          csrfTokenHash: params.session.csrfTokenHash,
          expiresAt: params.session.expiresAt,
          idleExpiresAt: params.session.idleExpiresAt,
          lastActivityAt: params.loginAt,
          ipAddress: params.session.ipAddress,
          userAgent: params.session.userAgent,
        },
      });

      return tx.user.update({
        where: { id: params.session.userId },
        data: {
          lastLoginAt: params.loginAt,
          ...(params.activateInvited ? { status: "ACTIVE" } : {}),
        },
      });
    });

    return toStoredUserRecord(updatedUser);
  }

  async findSessionByTokenHash(tokenHash: string): Promise<StoredSessionWithUser | null> {
    const row = await this.prisma.session.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!row) {
      return null;
    }

    return {
      sessionId: row.id,
      tokenHash: row.tokenHash,
      csrfTokenHash: row.csrfTokenHash,
      expiresAt: row.expiresAt,
      idleExpiresAt: row.idleExpiresAt,
      lastActivityAt: row.lastActivityAt,
      revokedAt: row.revokedAt,
      user: toStoredUserRecord(row.user),
    };
  }

  async touchSessionIdleExpiry(
    sessionId: string,
    lastActivityAt: Date,
    idleExpiresAt: Date,
  ): Promise<void> {
    await this.prisma.session.update({
      where: { id: sessionId },
      data: {
        lastActivityAt,
        idleExpiresAt,
      },
    });
  }

  async revokeSessionById(sessionId: string, revokedAt: Date): Promise<void> {
    await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt },
    });
  }

  async rotatePasswordAndSessions(params: {
    userId: string;
    newPasswordHash: string;
    changedAt: Date;
    newSession: CreateSessionInput;
  }): Promise<StoredUserRecord> {
    const updatedUser = await this.prisma.$transaction(async (tx) => {
      await tx.session.updateMany({
        where: { userId: params.userId, revokedAt: null },
        data: { revokedAt: params.changedAt },
      });

      const user = await tx.user.update({
        where: { id: params.userId },
        data: {
          passwordHash: params.newPasswordHash,
          mustChangePassword: false,
          status: "ACTIVE",
          passwordChangedAt: params.changedAt,
        },
      });

      await tx.session.create({
        data: {
          id: params.newSession.id,
          userId: params.newSession.userId,
          tokenHash: params.newSession.tokenHash,
          csrfTokenHash: params.newSession.csrfTokenHash,
          expiresAt: params.newSession.expiresAt,
          idleExpiresAt: params.newSession.idleExpiresAt,
          lastActivityAt: params.changedAt,
          ipAddress: params.newSession.ipAddress,
          userAgent: params.newSession.userAgent,
        },
      });

      return user;
    });

    return toStoredUserRecord(updatedUser);
  }
}

export class PrismaAuditStore implements AuditStore {
  constructor(private readonly prisma: PrismaClient) {}

  async append(input: RecordAuditEventInput): Promise<void> {
    await this.prisma.auditEvent.create({
      data: {
        actorUserId: input.actorUserId,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId ?? null,
        requestId: input.requestId ?? null,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
        metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
      },
    });
  }

  async list(query: AuditEventsQuery): Promise<AuditEventsListData> {
    const rows = await this.prisma.auditEvent.findMany({
      where: {
        ...(query.action ? { action: query.action } : {}),
        ...(query.resourceType ? { resourceType: query.resourceType } : {}),
        ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
      },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      include: {
        actorUser: {
          select: {
            email: true,
            displayName: true,
          },
        },
      },
    });

    const hasMore = rows.length > query.limit;
    const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
    const nextCursor = hasMore ? (pageRows[pageRows.length - 1]?.id ?? null) : null;

    return {
      items: pageRows.map((row) => ({
        id: row.id,
        actorUserId: row.actorUserId,
        actorEmail: row.actorUser?.email ?? null,
        actorDisplayName: row.actorUser?.displayName ?? null,
        action: row.action,
        resourceType: row.resourceType,
        resourceId: row.resourceId,
        occurredAt: row.occurredAt.toISOString(),
        requestId: row.requestId,
        metadata:
          row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
            ? (row.metadata as Record<string, unknown>)
            : {},
      })),
      nextCursor,
    };
  }
}

async function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Health probe timeout")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export class PostgresRedisHealthProbe implements HealthProbe {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly redis: Redis,
    private readonly timeoutMs = 2000,
  ) {}

  async checkPostgres(): Promise<ProbeResult> {
    const started = performance.now();
    try {
      await runWithTimeout(this.prisma.$queryRaw`SELECT 1`, this.timeoutMs);
      return {
        status: "healthy",
        latencyMs: Math.round(performance.now() - started),
      };
    } catch {
      return {
        status: "unhealthy",
        latencyMs: null,
      };
    }
  }

  async checkRedis(): Promise<ProbeResult> {
    const started = performance.now();
    try {
      if (this.redis.status === "wait") {
        await runWithTimeout(this.redis.connect(), this.timeoutMs);
      }
      const pong = await runWithTimeout(this.redis.ping(), this.timeoutMs);
      if (pong !== "PONG") {
        return { status: "unhealthy", latencyMs: null };
      }
      return {
        status: "healthy",
        latencyMs: Math.round(performance.now() - started),
      };
    } catch {
      return {
        status: "unhealthy",
        latencyMs: null,
      };
    }
  }
}
