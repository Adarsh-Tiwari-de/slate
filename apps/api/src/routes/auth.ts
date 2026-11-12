import { buildChangePasswordSchema, LoginRequestSchema } from "@slate/contracts";
import { Router, type CookieOptions, type Request } from "express";
import rateLimit from "express-rate-limit";
import { requireAuth } from "../middleware/auth.js";
import type { AuthService, RequestClientMeta } from "../services/auth-service.js";

export interface AuthRouterConfig {
  sessionCookieName: string;
  cookieSecure: boolean;
  passwordMinLength: number;
  loginRateLimitWindowMs: number;
  loginRateLimitMax: number;
}

function getClientMeta(req: Request): RequestClientMeta {
  return {
    requestId: req.requestId,
    ipAddress: req.ip ?? null,
    userAgent: req.header("user-agent") ?? null,
  };
}

function cookieOptions(config: AuthRouterConfig, expires?: Date): CookieOptions {
  return {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: "lax",
    path: "/",
    ...(expires ? { expires } : {}),
  };
}

export function createAuthRouter(authService: AuthService, config: AuthRouterConfig): Router {
  const router = Router();
  const changePasswordSchema = buildChangePasswordSchema(config.passwordMinLength);

  const loginLimiter = rateLimit({
    windowMs: config.loginRateLimitWindowMs,
    limit: config.loginRateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: "Too many sign-in attempts. Please wait and try again.",
          requestId: req.requestId,
        },
      });
    },
  });

  router.post("/login", loginLimiter, async (req, res, next) => {
    try {
      const payload = LoginRequestSchema.parse(req.body);
      const result = await authService.login(payload, getClientMeta(req));

      res.cookie(
        config.sessionCookieName,
        result.sessionToken,
        cookieOptions(config, result.cookieExpiresAt),
      );
      res.status(200).json({
        data: result.sessionData,
        meta: {
          requestId: req.requestId,
        },
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/logout", requireAuth, async (req, res, next) => {
    try {
      await authService.logout(req.auth!, getClientMeta(req));
      res.clearCookie(config.sessionCookieName, cookieOptions(config));
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  router.get("/me", requireAuth, (req, res) => {
    res.status(200).json({
      data: authService.buildMePayload(req.auth!),
      meta: {
        requestId: req.requestId,
      },
    });
  });

  router.post("/change-password", requireAuth, async (req, res, next) => {
    try {
      const payload = changePasswordSchema.parse(req.body);
      const result = await authService.changePassword(req.auth!, payload, getClientMeta(req));

      res.cookie(
        config.sessionCookieName,
        result.sessionToken,
        cookieOptions(config, result.cookieExpiresAt),
      );
      res.status(200).json({
        data: result.sessionData,
        meta: {
          requestId: req.requestId,
        },
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
