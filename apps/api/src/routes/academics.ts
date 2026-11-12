import { Router } from "express";
import { sendSuccess } from "../lib/http.js";
import { requireActivePassword, requireAuth } from "../middleware/auth.js";
import type { AcademicsService } from "../services/academics-service.js";

export function createAcademicsRouter(academicsService: AcademicsService): Router {
  const router = Router();

  router.use(requireAuth);
  router.use(requireActivePassword);

  router.get("/my-subjects", async (req, res, next) => {
    try {
      const items = await academicsService.getMySubjects(req.auth!.user);
      sendSuccess(req, res, { items });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
