import { Router } from "express";
import { z } from "zod";
import { getClientMeta, parseUuidParam, sendSuccess } from "../lib/http.js";
import { requireActivePassword } from "../middleware/auth.js";
import type { TranscriptService } from "../services/transcript-service.js";

const TranscriptQuerySchema = z.object({
  versionId: z.string().uuid("Transcript versionId must be a valid UUID.").optional(),
});

export function createTranscriptRouter(transcriptService?: TranscriptService): Router {
  const router = Router({ mergeParams: true });
  if (!transcriptService) {
    return router;
  }

  router.use(requireActivePassword);

  router.get("/:lectureId/transcript", async (req, res, next) => {
    try {
      const lectureId = parseUuidParam(req.params.lectureId);
      const query = TranscriptQuerySchema.parse({
        versionId: typeof req.query.versionId === "string" ? req.query.versionId : undefined,
      });
      const detail = await transcriptService.getTranscript(
        req.auth!.user,
        lectureId,
        query.versionId,
      );
      sendSuccess(req, res, detail);
    } catch (error) {
      next(error);
    }
  });

  router.get("/:lectureId/transcript/versions", async (req, res, next) => {
    try {
      const lectureId = parseUuidParam(req.params.lectureId);
      const items = await transcriptService.listVersions(req.auth!.user, lectureId);
      sendSuccess(req, res, { items });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:lectureId/transcript/versions", async (req, res, next) => {
    try {
      const lectureId = parseUuidParam(req.params.lectureId);
      const created = await transcriptService.createVersion(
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

  router.patch("/:lectureId/transcript/segments/:segmentId", async (req, res, next) => {
    try {
      const lectureId = parseUuidParam(req.params.lectureId);
      const segmentId = parseUuidParam(req.params.segmentId);
      const updated = await transcriptService.updateSegment(
        req.auth!.user,
        lectureId,
        segmentId,
        req.body,
        getClientMeta(req),
      );
      sendSuccess(req, res, updated);
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:lectureId/transcript/speakers/:speakerId", async (req, res, next) => {
    try {
      const lectureId = parseUuidParam(req.params.lectureId);
      const speakerId = parseUuidParam(req.params.speakerId);
      const updated = await transcriptService.updateSpeaker(
        req.auth!.user,
        lectureId,
        speakerId,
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
