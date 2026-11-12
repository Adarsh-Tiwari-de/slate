import type { UserRole } from "@slate/contracts";
import { hasAllowedRole, type PolicyActor } from "@slate/domain";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { AppError } from "../lib/errors.js";
import { verifySessionCsrfToken, type AuthService } from "../services/auth-service.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function authenticateSession(authService: AuthService, cookieName: string): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const rawCookie = req.cookies?.[cookieName];
    if (typeof rawCookie !== "string" || rawCookie.length === 0) {
      next();
      return;
    }

    try {
      const resolved = await authService.resolveSession(rawCookie);
      if (resolved) {
        req.auth = resolved;
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireCsrf(params: {
  allowedOrigin: string;
  sessionSecret: string;
}): RequestHandler {
  const expectedOrigin = new URL(params.allowedOrigin).origin;

  return (req: Request, _res: Response, next: NextFunction): void => {
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }

    const originHeader = req.header("origin");
    if (originHeader) {
      try {
        const incomingOrigin = new URL(originHeader).origin;
        if (incomingOrigin !== expectedOrigin) {
          next(
            new AppError({
              statusCode: 403,
              code: "CSRF_INVALID",
              message: "Cross-origin request rejected.",
            }),
          );
          return;
        }
      } catch {
        next(
          new AppError({
            statusCode: 403,
            code: "CSRF_INVALID",
            message: "Invalid request origin.",
          }),
        );
        return;
      }
    }

    if (req.auth) {
      const candidateToken = req.header("x-csrf-token");
      if (
        !candidateToken ||
        !verifySessionCsrfToken({
          sessionId: req.auth.sessionId,
          csrfTokenHash: req.auth.csrfTokenHash,
          sessionSecret: params.sessionSecret,
          candidateToken,
        })
      ) {
        next(
          new AppError({
            statusCode: 403,
            code: "CSRF_INVALID",
            message: "Invalid or missing CSRF token.",
          }),
        );
        return;
      }
    }

    next();
  };
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    next(
      new AppError({
        statusCode: 401,
        code: "UNAUTHORIZED",
        message: "Authentication required.",
      }),
    );
    return;
  }
  next();
}

export function requireActivePassword(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    next(
      new AppError({
        statusCode: 401,
        code: "UNAUTHORIZED",
        message: "Authentication required.",
      }),
    );
    return;
  }

  if (req.auth.user.mustChangePassword) {
    next(
      new AppError({
        statusCode: 403,
        code: "PASSWORD_CHANGE_REQUIRED",
        message: "You must change your password before continuing.",
      }),
    );
    return;
  }
  next();
}

function toPolicyActor(req: Request): PolicyActor {
  const user = req.auth!.user;
  return {
    id: user.id,
    role: user.role,
    status: user.status,
    mustChangePassword: user.mustChangePassword,
  };
}

export function requireRole(...allowedRoles: UserRole[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(
        new AppError({
          statusCode: 401,
          code: "UNAUTHORIZED",
          message: "Authentication required.",
        }),
      );
      return;
    }

    if (req.auth.user.mustChangePassword) {
      next(
        new AppError({
          statusCode: 403,
          code: "PASSWORD_CHANGE_REQUIRED",
          message: "You must change your password before continuing.",
        }),
      );
      return;
    }

    if (!hasAllowedRole(toPolicyActor(req), allowedRoles)) {
      next(
        new AppError({
          statusCode: 403,
          code: "FORBIDDEN",
          message: "You do not have permission to perform this action.",
        }),
      );
      return;
    }

    next();
  };
}
