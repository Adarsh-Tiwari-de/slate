import { Router } from "express";
import { z } from "zod";
import { parseUuidParam, sendSuccess } from "../lib/http.js";
import { requireActivePassword, requireAuth } from "../middleware/auth.js";
import type { ProvidersNotificationsService } from "../services/providers-notifications-service.js";

const NotificationsQuerySchema = z.object({
  unreadOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export function createNotificationsRouter(
  providersNotificationsService: ProvidersNotificationsService,
): Router {
  const router = Router();

  router.use(requireAuth);
  router.use(requireActivePassword);

  router.get("/", async (req, res, next) => {
    try {
      const query = NotificationsQuerySchema.parse(req.query);
      const data = await providersNotificationsService.listNotifications(req.auth!.user, query);
      sendSuccess(req, res, data);
    } catch (error) {
      next(error);
    }
  });

  router.post("/read-all", async (req, res, next) => {
    try {
      const data = await providersNotificationsService.markAllNotificationsRead(req.auth!.user);
      sendSuccess(req, res, data);
    } catch (error) {
      next(error);
    }
  });

  router.post("/:notificationId/read", async (req, res, next) => {
    try {
      const notificationId = parseUuidParam(req.params.notificationId);
      const updated = await providersNotificationsService.markNotificationRead(
        req.auth!.user,
        notificationId,
      );
      sendSuccess(req, res, updated);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
