import { Router } from "express";
import { z } from "zod";
import { getClientMeta, parseUuidParam, sendSuccess } from "../lib/http.js";
import { requireActivePassword } from "../middleware/auth.js";
import type { NotesService } from "../services/notes-service.js";

const NotesQuerySchema = z.object({
  versionId: z.string().uuid("Notes versionId must be a valid UUID.").optional(),
});

export function createNotesRouter(notesService?: NotesService): Router {
  const router = Router({ mergeParams: true });
  if (!notesService) {
    return router;
  }

  router.use(requireActivePassword);

  router.get("/:lectureId/notes", async (req, res, next) => {
    try {
      const lectureId = parseUuidParam(req.params.lectureId);
      const query = NotesQuerySchema.parse({
        versionId: typeof req.query.versionId === "string" ? req.query.versionId : undefined,
      });
      const detail = await notesService.getNotes(req.auth!.user, lectureId, query.versionId);
      sendSuccess(req, res, detail);
    } catch (error) {
      next(error);
    }
  });

  router.get("/:lectureId/notes/versions", async (req, res, next) => {
    try {
      const lectureId = parseUuidParam(req.params.lectureId);
      const items = await notesService.listVersions(req.auth!.user, lectureId);
      sendSuccess(req, res, { items });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:lectureId/notes/generate", async (req, res, next) => {
    try {
      const lectureId = parseUuidParam(req.params.lectureId);
      const state = await notesService.generateNotes(
        req.auth!.user,
        lectureId,
        req.body,
        getClientMeta(req),
      );
      sendSuccess(req, res, state, 202);
    } catch (error) {
      next(error);
    }
  });

  router.post("/:lectureId/notes/versions", async (req, res, next) => {
    try {
      const lectureId = parseUuidParam(req.params.lectureId);
      const created = await notesService.createVersion(
        req.auth!.user,
        lectureId,
        req.body,
        getClientMeta(req),
      );
      sendSuccess(req, res, created, 201);
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:lectureId/notes", async (req, res, next) => {
    try {
      const lectureId = parseUuidParam(req.params.lectureId);
      const updated = await notesService.updateCurrentNotes(
        req.auth!.user,
        lectureId,
        req.body,
        getClientMeta(req),
      );
      sendSuccess(req, res, updated);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
