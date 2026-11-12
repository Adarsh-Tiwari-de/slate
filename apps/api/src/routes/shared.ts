import { Router } from "express";
import rateLimit from "express-rate-limit";
import { sendSuccess } from "../lib/http.js";
import { requireActivePassword, requireAuth, requireRole } from "../middleware/auth.js";
import type { ShareRecycleService } from "../services/share-recycle-service.js";

export function createSharedPublicRouter(
  shareRecycleService: ShareRecycleService,
  options?: { rateLimitWindowMs?: number; rateLimitMax?: number },
): Router {
  const router = Router();

  const publicShareLimiter = rateLimit({
    windowMs: options?.rateLimitWindowMs ?? 60_000,
    limit: options?.rateLimitMax ?? 60,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: "Too many shared lecture requests. Please wait a moment and try again.",
          requestId: req.requestId,
        },
      });
    },
  });

  router.get("/:token", publicShareLimiter, async (req, res, next) => {
    try {
      const tokenParam = Array.isArray(req.params.token) ? req.params.token[0] : req.params.token;
      const payload = await shareRecycleService.resolvePublicSharedLecture(tokenParam ?? "");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
      sendSuccess(req, res, payload);
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export function createRecycleBinRouter(shareRecycleService: ShareRecycleService): Router {
  const router = Router();

  router.use(requireAuth);
  router.use(requireActivePassword);
  router.use(requireRole("TEACHER", "ADMIN"));

  router.get("/", async (req, res, next) => {
    try {
      const items = await shareRecycleService.listTrashedLectures(req.auth!.user);
      sendSuccess(req, res, { items });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
