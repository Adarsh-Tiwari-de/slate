import crypto from "node:crypto";
import type { AuthSessionData, AuthUser, UserRole, UserStatus } from "@slate/contracts";
import { deriveUiPermissions } from "@slate/domain";
import {
  generateOpaqueToken,
  hashPassword,
  hashSessionToken,
  timingSafeHexEquals,
  verifyPassword,
  verifyPasswordOrDummy,
} from "../lib/crypto.js";
import { AppError } from "../lib/errors.js";
import type { AuthenticatedContext, AuthenticatedUser } from "../types/express.d.ts";
import type { AuditService } from "./audit-service.js";

export interface StoredUserRecord {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  role: UserRole;
  status: UserStatus;
  mustChangePassword: boolean;
  lastLoginAt: Date | null;
}

export interface StoredSessionWithUser {
  sessionId: string;
  tokenHash: string;
  csrfTokenHash: string;
  expiresAt: Date;
  idleExpiresAt: Date;
  lastActivityAt: Date;
  revokedAt: Date | null;
  user: StoredUserRecord;
}

export interface CreateSessionInput {
  id: string;
  userId: string;
  tokenHash: string;
  csrfTokenHash: string;
  expiresAt: Date;
  idleExpiresAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
}

export function deriveSessionCsrfToken(
  sessionId: string,
  csrfTokenHash: string,
  sessionSecret: string,
): string {
  return hashSessionToken(`csrf:${sessionId}:${csrfTokenHash}`, sessionSecret);
}

export function verifySessionCsrfToken(params: {
  sessionId: string;
  csrfTokenHash: string;
  sessionSecret: string;
  candidateToken: string;
}): boolean {
  const expected = deriveSessionCsrfToken(
    params.sessionId,
    params.csrfTokenHash,
    params.sessionSecret,
  );
  return timingSafeHexEquals(expected, params.candidateToken);
}

export interface AuthStore {
  findUserByEmail(email: string): Promise<StoredUserRecord | null>;
  findUserById(userId: string): Promise<StoredUserRecord | null>;
  createSessionAndMarkLogin(params: {
    session: CreateSessionInput;
    loginAt: Date;
    activateInvited: boolean;
  }): Promise<StoredUserRecord>;
  findSessionByTokenHash(tokenHash: string): Promise<StoredSessionWithUser | null>;
  touchSessionIdleExpiry(
    sessionId: string,
    lastActivityAt: Date,
    idleExpiresAt: Date,
  ): Promise<void>;
  revokeSessionById(sessionId: string, revokedAt: Date): Promise<void>;
  rotatePasswordAndSessions(params: {
    userId: string;
    newPasswordHash: string;
    changedAt: Date;
    newSession: CreateSessionInput;
  }): Promise<StoredUserRecord>;
}

export interface AuthServiceConfig {
  sessionSecret: string;
  sessionIdleTtlMinutes: number;
  sessionAbsoluteTtlHours: number;
}

export interface RequestClientMeta {
  requestId: string;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface LoginResult {
  sessionToken: string;
  cookieExpiresAt: Date;
  sessionData: AuthSessionData;
}

export function toAuthUserDto(user: AuthenticatedUser): AuthUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    status: user.status,
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
  };
}

export class AuthService {
  constructor(
    private readonly store: AuthStore,
    private readonly audit: AuditService,
    private readonly config: AuthServiceConfig,
    private readonly nowFn: () => Date = () => new Date(),
  ) {}

  private computeSessionDeadlines(now: Date): {
    expiresAt: Date;
    idleExpiresAt: Date;
  } {
    const expiresAt = new Date(
      now.getTime() + this.config.sessionAbsoluteTtlHours * 60 * 60 * 1000,
    );
    const idleExpiresAt = new Date(now.getTime() + this.config.sessionIdleTtlMinutes * 60 * 1000);
    return { expiresAt, idleExpiresAt };
  }

  async login(
    input: { email: string; password: string },
    meta: RequestClientMeta,
  ): Promise<LoginResult> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const user = await this.store.findUserByEmail(normalizedEmail);
    const passwordMatches = await verifyPasswordOrDummy(user?.passwordHash, input.password);

    if (!user || !passwordMatches) {
      await this.audit.record({
        actorUserId: user?.id ?? null,
        action: "AUTH_LOGIN_FAILED",
        resourceType: "USER",
        resourceId: user?.id ?? null,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { reason: "invalid_credentials" },
      });
      throw new AppError({
        statusCode: 401,
        code: "INVALID_CREDENTIALS",
        message: "Invalid email or password.",
      });
    }

    if (user.status === "DISABLED") {
      await this.audit.record({
        actorUserId: user.id,
        action: "AUTH_LOGIN_BLOCKED_DISABLED",
        resourceType: "USER",
        resourceId: user.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { role: user.role },
      });
      throw new AppError({
        statusCode: 403,
        code: "ACCOUNT_DISABLED",
        message: "This account has been disabled. Contact your administrator.",
      });
    }

    const now = this.nowFn();
    const sessionId = crypto.randomUUID();
    const sessionToken = generateOpaqueToken(32);
    const csrfSeed = generateOpaqueToken(32);
    const tokenHash = hashSessionToken(sessionToken, this.config.sessionSecret);
    const csrfTokenHash = hashSessionToken(csrfSeed, this.config.sessionSecret);
    const { expiresAt, idleExpiresAt } = this.computeSessionDeadlines(now);

    const updatedUser = await this.store.createSessionAndMarkLogin({
      session: {
        id: sessionId,
        userId: user.id,
        tokenHash,
        csrfTokenHash,
        expiresAt,
        idleExpiresAt,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
      loginAt: now,
      activateInvited: user.status === "INVITED" && !user.mustChangePassword,
    });

    await this.audit.record({
      actorUserId: updatedUser.id,
      action: "AUTH_LOGIN_SUCCEEDED",
      resourceType: "USER",
      resourceId: updatedUser.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        role: updatedUser.role,
        mustChangePassword: updatedUser.mustChangePassword,
      },
    });

    return {
      sessionToken,
      cookieExpiresAt: expiresAt,
      sessionData: {
        user: toAuthUserDto(updatedUser),
        permissions: deriveUiPermissions(updatedUser.role),
        csrfToken: deriveSessionCsrfToken(sessionId, csrfTokenHash, this.config.sessionSecret),
      },
    };
  }

  async resolveSession(rawToken: string): Promise<AuthenticatedContext | null> {
    if (!rawToken) {
      return null;
    }
    const tokenHash = hashSessionToken(rawToken, this.config.sessionSecret);
    const record = await this.store.findSessionByTokenHash(tokenHash);
    if (!record) {
      return null;
    }

    const now = this.nowFn();
    if (
      record.revokedAt !== null ||
      record.expiresAt.getTime() <= now.getTime() ||
      record.idleExpiresAt.getTime() <= now.getTime() ||
      record.user.status === "DISABLED"
    ) {
      return null;
    }

    // Sliding idle timeout refresh throttled to once per 60 seconds to limit write amplification.
    if (now.getTime() - record.lastActivityAt.getTime() >= 60_000) {
      const nextIdleExpiresAt = new Date(
        Math.min(
          record.expiresAt.getTime(),
          now.getTime() + this.config.sessionIdleTtlMinutes * 60 * 1000,
        ),
      );
      await this.store.touchSessionIdleExpiry(record.sessionId, now, nextIdleExpiresAt);
    }

    return {
      sessionId: record.sessionId,
      csrfTokenHash: record.csrfTokenHash,
      user: {
        id: record.user.id,
        email: record.user.email,
        displayName: record.user.displayName,
        role: record.user.role,
        status: record.user.status,
        mustChangePassword: record.user.mustChangePassword,
        lastLoginAt: record.user.lastLoginAt,
      },
    };
  }

  buildMePayload(auth: AuthenticatedContext): {
    user: AuthUser;
    permissions: ReturnType<typeof deriveUiPermissions>;
    csrfToken: string;
  } {
    return {
      user: toAuthUserDto(auth.user),
      permissions: deriveUiPermissions(auth.user.role),
      csrfToken: deriveSessionCsrfToken(
        auth.sessionId,
        auth.csrfTokenHash,
        this.config.sessionSecret,
      ),
    };
  }

  async logout(auth: AuthenticatedContext, meta: RequestClientMeta): Promise<void> {
    const now = this.nowFn();
    await this.store.revokeSessionById(auth.sessionId, now);
    await this.audit.record({
      actorUserId: auth.user.id,
      action: "AUTH_LOGOUT",
      resourceType: "SESSION",
      resourceId: auth.sessionId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }

  async changePassword(
    auth: AuthenticatedContext,
    input: { currentPassword: string; newPassword: string },
    meta: RequestClientMeta,
  ): Promise<LoginResult> {
    const user = await this.store.findUserById(auth.user.id);
    if (!user || user.status === "DISABLED") {
      throw new AppError({
        statusCode: 401,
        code: "UNAUTHORIZED",
        message: "Authentication required.",
      });
    }

    const currentMatches = await verifyPassword(user.passwordHash, input.currentPassword);
    if (!currentMatches) {
      await this.audit.record({
        actorUserId: user.id,
        action: "AUTH_PASSWORD_CHANGE_FAILED",
        resourceType: "USER",
        resourceId: user.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { reason: "invalid_current_password" },
      });
      throw new AppError({
        statusCode: 401,
        code: "INVALID_CREDENTIALS",
        message: "Current password is incorrect.",
      });
    }

    const now = this.nowFn();
    const newPasswordHash = await hashPassword(input.newPassword);
    const sessionId = crypto.randomUUID();
    const sessionToken = generateOpaqueToken(32);
    const csrfSeed = generateOpaqueToken(32);
    const tokenHash = hashSessionToken(sessionToken, this.config.sessionSecret);
    const csrfTokenHash = hashSessionToken(csrfSeed, this.config.sessionSecret);
    const { expiresAt, idleExpiresAt } = this.computeSessionDeadlines(now);

    const updatedUser = await this.store.rotatePasswordAndSessions({
      userId: user.id,
      newPasswordHash,
      changedAt: now,
      newSession: {
        id: sessionId,
        userId: user.id,
        tokenHash,
        csrfTokenHash,
        expiresAt,
        idleExpiresAt,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });

    await this.audit.record({
      actorUserId: updatedUser.id,
      action: "AUTH_PASSWORD_CHANGED",
      resourceType: "USER",
      resourceId: updatedUser.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        priorSessionsRevoked: true,
      },
    });

    return {
      sessionToken,
      cookieExpiresAt: expiresAt,
      sessionData: {
        user: toAuthUserDto(updatedUser),
        permissions: deriveUiPermissions(updatedUser.role),
        csrfToken: deriveSessionCsrfToken(sessionId, csrfTokenHash, this.config.sessionSecret),
      },
    };
  }
}
