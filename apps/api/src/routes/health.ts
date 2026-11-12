import { Router } from "express";
import type { HealthService } from "../services/health-service.js";

export function createHealthRouter(healthService: HealthService): Router {
  const router = Router();

  router.get("/", async (req, res, next) => {
    try {
      const health = await healthService.getPublicHealth();
      if (health.status !== "ok") {
        res.status(503).json({
          error: {
            code: "DEPENDENCY_UNAVAILABLE",
            message: "Service dependencies are unavailable.",
            requestId: req.requestId,
          },
        });
        return;
      }

      res.status(200).json({
        data: health,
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
