import {
  CreateShareLinkRequestSchema,
  CreateUploadSessionRequestSchema,
  LecturesListQuerySchema,
  NotesExportFormatSchema,
  type ProcessingProgressEvent,
  RetryLectureProcessingRequestSchema,
  TranscriptExportFormatSchema,
} from "@slate/contracts";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { AppError } from "../lib/errors.js";
import {
  buildContentDisposition,
  generateNotesExport,
  generateTranscriptExport,
} from "../lib/exports.js";
import { getClientMeta, parseUuidParam, sendSuccess } from "../lib/http.js";
import { requireActivePassword, requireAuth, requireRole } from "../middleware/auth.js";
import type { LecturesService } from "../services/lectures-service.js";
import type { NotesService } from "../services/notes-service.js";
import type { ProcessingService } from "../services/processing-service.js";
import type { ShareRecycleService } from "../services/share-recycle-service.js";
import type { TranscriptService } from "../services/transcript-service.js";

const ExportTranscriptQuerySchema = z.object({
  format: TranscriptExportFormatSchema.default("txt"),
  versionId: z.string().uuid().optional(),
});

const ExportNotesQuerySchema = z.object({
  format: NotesExportFormatSchema.default("pdf"),
  versionId: z.string().uuid().optional(),
});

function parseHttpByteRange(
  rangeHeader: string,
  totalBytes: number,
): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) {
    return null;
  }
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) {
    return null;
  }

  let start: number;
  let end: number;

  if (!rawStart && rawEnd) {
    const suffixLength = Number(rawEnd);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
      return null;
    }
    start = Math.max(0, totalBytes - suffixLength);
    end = totalBytes - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd ? Number(rawEnd) : totalBytes - 1;
  }

  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    start >= totalBytes
  ) {
    return null;
  }

  return { start, end: Math.min(end, totalBytes - 1) };
}

export function createLecturesRouter(
  lecturesService: LecturesService,
  processingService?: ProcessingService,
  transcriptService?: TranscriptService,
  notesService?: NotesService,
  shareRecycleService?: ShareRecycleService,
  rateLimits?: { uploadInitMax?: number; exportMax?: number },
): Router {
  const router = Router();

  const uploadInitLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: rateLimits?.uploadInitMax ?? 120,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: "Too many upload initialization requests. Please wait before uploading again.",
          requestId: req.requestId,
        },
      });
    },
  });

  const exportLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: rateLimits?.exportMax ?? 240,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: "Too many export requests. Please wait a moment and try again.",
          requestId: req.requestId,
        },
      });
    },
  });

  router.use(requireAuth);
  router.use(requireActivePassword);

  router.get("/", async (req, res, next) => {
    try {
      const query = LecturesListQuerySchema.parse(req.query);
      const items = await lecturesService.listLectures(req.auth!.user, query);
      sendSuccess(req, res, { items });
    } catch (error) {
      next(error);
    }
  });

  if (shareRecycleService) {
    router.get("/trash", requireRole("TEACHER", "ADMIN"), async (req, res, next) => {
      try {
        const items = await shareRecycleService.listTrashedLectures(req.auth!.user);
        sendSuccess(req, res, { items });
      } catch (error) {
        next(error);
      }
    });
  }

  router.post(
    "/uploads",
    uploadInitLimiter,
    requireRole("TEACHER", "ADMIN"),
    async (req, res, next) => {
      try {
        const payload = CreateUploadSessionRequestSchema.parse(req.body);
        const session = await lecturesService.createUploadSession(req.auth!.user, payload);
        sendSuccess(req, res, session, 201);
      } catch (error) {
        next(error);
      }
    },
  );

  router.put(
    "/uploads/:uploadId/content",
    requireRole("TEACHER", "ADMIN"),
    async (req, res, next) => {
      try {
        const uploadId = parseUuidParam(req.params.uploadId);
        const result = await lecturesService.uploadContentStream(
          req.auth!.user,
          uploadId,
          req,
          req.header("content-type"),
        );
        sendSuccess(req, res, result);
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    "/uploads/:uploadId/complete",
    requireRole("TEACHER", "ADMIN"),
    async (req, res, next) => {
      try {
        const uploadId = parseUuidParam(req.params.uploadId);
        const lecture = await lecturesService.completeUploadSession(
          req.auth!.user,
          uploadId,
          getClientMeta(req),
        );
        sendSuccess(req, res, lecture, 201);
      } catch (error) {
        next(error);
      }
    },
  );

  router.get("/:lectureId", async (req, res, next) => {
    try {
      const lectureId = parseUuidParam(req.params.lectureId);
      const lecture = await lecturesService.getLectureDetail(req.auth!.user, lectureId);
      sendSuccess(req, res, lecture);
    } catch (error) {
      next(error);
    }
  });

  if (processingService) {
    router.get("/:lectureId/processing", async (req, res, next) => {
      try {
        const lectureId = parseUuidParam(req.params.lectureId);
        const state = await processingService.getLectureProcessingState(req.auth!.user, lectureId);
        sendSuccess(req, res, state);
      } catch (error) {
        next(error);
      }
    });

    router.get("/:lectureId/events", async (req, res, next) => {
      try {
        const lectureId = parseUuidParam(req.params.lectureId);
        const { initialEvent, subscribe } = await processingService.authorizeEventSubscription(
          req.auth!.user,
          lectureId,
        );

        res.status(200);
        res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache, no-transform");
        res.setHeader("Connection", "keep-alive");
        res.setHeader("X-Accel-Buffering", "no");
        res.flushHeaders();

        const writeEvent = (event: ProcessingProgressEvent): void => {
          if (!res.writableEnded) {
            res.write(`event: processing\ndata: ${JSON.stringify(event)}\n\n`);
          }
        };

        if (initialEvent) {
          writeEvent(initialEvent);
        }

        const unsubscribe = await subscribe(writeEvent);
        const keepaliveTimer = setInterval(() => {
          if (!res.writableEnded) {
            res.write(": keepalive\n\n");
          }
        }, 15_000);
        keepaliveTimer.unref();

        let closed = false;
        const cleanup = (): void => {
          if (closed) {
            return;
          }
          closed = true;
          clearInterval(keepaliveTimer);
          void unsubscribe().finally(() => {
            if (!res.writableEnded) {
              res.end();
            }
          });
        };

        req.on("close", cleanup);
        res.on("close", cleanup);
      } catch (error) {
        if (!res.headersSent) {
          next(error);
        }
      }
    });

    router.post("/:lectureId/retry", requireRole("TEACHER", "ADMIN"), async (req, res, next) => {
      try {
        const lectureId = parseUuidParam(req.params.lectureId);
        const payload = RetryLectureProcessingRequestSchema.parse(req.body ?? {});
        const state = await processingService.retryLectureProcessing(
          req.auth!.user,
          lectureId,
          payload,
          getClientMeta(req),
        );
        sendSuccess(req, res, state, 202);
      } catch (error) {
        next(error);
      }
    });

    router.post(
      "/:lectureId/processing/cancel",
      requireRole("TEACHER", "ADMIN"),
      async (req, res, next) => {
        try {
          const lectureId = parseUuidParam(req.params.lectureId);
          const state = await processingService.cancelLectureProcessing(
            req.auth!.user,
            lectureId,
            getClientMeta(req),
          );
          sendSuccess(req, res, state);
        } catch (error) {
          next(error);
        }
      },
    );
  }

  router.post("/:lectureId/publish", requireRole("TEACHER", "ADMIN"), async (req, res, next) => {
    try {
      const lectureId = parseUuidParam(req.params.lectureId);
      const updated = await lecturesService.publishLecture(
        req.auth!.user,
        lectureId,
        getClientMeta(req),
      );
      sendSuccess(req, res, updated);
    } catch (error) {
      next(error);
    }
  });

  router.post("/:lectureId/unpublish", requireRole("TEACHER", "ADMIN"), async (req, res, next) => {
    try {
      const lectureId = parseUuidParam(req.params.lectureId);
      const updated = await lecturesService.unpublishLecture(
        req.auth!.user,
        lectureId,
        getClientMeta(req),
      );
      sendSuccess(req, res, updated);
    } catch (error) {
      next(error);
    }
  });

  router.get("/:lectureId/preview", requireRole("TEACHER", "ADMIN"), async (req, res, next) => {
    try {
      const lectureId = parseUuidParam(req.params.lectureId);
      const lecture = await lecturesService.getPreviewLectureDetail(req.auth!.user, lectureId);
      const transcript = transcriptService
        ? await transcriptService.getTranscript(req.auth!.user, lectureId).catch((err) => {
            if (err instanceof AppError && err.statusCode === 404) return null;
            throw err;
          })
        : null;
      const notes = notesService
        ? await notesService.getNotes(req.auth!.user, lectureId).catch((err) => {
            if (err instanceof AppError && err.statusCode === 404) return null;
            throw err;
          })
        : null;

      sendSuccess(req, res, {
        lecture,
        transcript,
        notes,
        notice:
          "Student preview: unpublished edits or draft content remain hidden from students until published.",
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:lectureId/audio", async (req, res, next) => {
    try {
      const lectureId = parseUuidParam(req.params.lectureId);
      const asset = await lecturesService.resolveAudioStreamTarget(req.auth!.user, lectureId);
      const rangeHeader = req.header("range");
      const safeName = asset.originalFilename.replace(/["\\\r\n;]/g, "_");

      res.setHeader("Accept-Ranges", "bytes");
      res.setHeader("Content-Type", asset.mimeType);
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Disposition", `inline; filename="${safeName}"`);

      if (rangeHeader) {
        const parsed = parseHttpByteRange(rangeHeader, asset.sizeBytes);
        if (!parsed) {
          res.status(416);
          res.setHeader("Content-Range", `bytes */${asset.sizeBytes}`);
          res.end();
          return;
        }
        const chunkLength = parsed.end - parsed.start + 1;
        res.status(206);
        res.setHeader("Content-Range", `bytes ${parsed.start}-${parsed.end}/${asset.sizeBytes}`);
        res.setHeader("Content-Length", String(chunkLength));
        const stream = lecturesService.openAudioReadStream(asset.storageKey, parsed);
        stream.on("error", (streamErr) => {
          if (!res.headersSent) next(streamErr);
          else res.destroy();
        });
        stream.pipe(res);
        return;
      }

      res.status(200);
      res.setHeader("Content-Length", String(asset.sizeBytes));
      const stream = lecturesService.openAudioReadStream(asset.storageKey);
      stream.on("error", (streamErr) => {
        if (!res.headersSent) next(streamErr);
        else res.destroy();
      });
      stream.pipe(res);
    } catch (error) {
      next(error);
    }
  });

  router.get("/:lectureId/exports/transcript", exportLimiter, async (req, res, next) => {
    try {
      if (!transcriptService) {
        throw new AppError({
          statusCode: 503,
          code: "DEPENDENCY_UNAVAILABLE",
          message: "Transcript service is not configured.",
        });
      }
      const lectureId = parseUuidParam(req.params.lectureId);
      const query = ExportTranscriptQuerySchema.parse(req.query);
      const lecture = await lecturesService.getLectureDetail(req.auth!.user, lectureId);
      const transcript = await transcriptService.getTranscript(
        req.auth!.user,
        lectureId,
        query.versionId,
      );
      const file = await generateTranscriptExport(lecture, transcript, query.format);
      res.status(200);
      res.setHeader("Content-Type", file.contentType);
      res.setHeader("Content-Disposition", buildContentDisposition(file.filename));
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.send(file.data);
    } catch (error) {
      next(error);
    }
  });

  router.get("/:lectureId/exports/notes", exportLimiter, async (req, res, next) => {
    try {
      if (!notesService) {
        throw new AppError({
          statusCode: 503,
          code: "DEPENDENCY_UNAVAILABLE",
          message: "Notes service is not configured.",
        });
      }
      const lectureId = parseUuidParam(req.params.lectureId);
      const query = ExportNotesQuerySchema.parse(req.query);
      const lecture = await lecturesService.getLectureDetail(req.auth!.user, lectureId);
      const notes = await notesService.getNotes(req.auth!.user, lectureId, query.versionId);
      const file = await generateNotesExport(lecture, notes, query.format);
      res.status(200);
      res.setHeader("Content-Type", file.contentType);
      res.setHeader("Content-Disposition", buildContentDisposition(file.filename));
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.send(file.data);
    } catch (error) {
      next(error);
    }
  });

  if (shareRecycleService) {
    router.delete("/:lectureId", requireRole("TEACHER", "ADMIN"), async (req, res, next) => {
      try {
        const lectureId = parseUuidParam(req.params.lectureId);
        await shareRecycleService.trashLecture(req.auth!.user, lectureId, getClientMeta(req));
        res.status(204).send();
      } catch (error) {
        next(error);
      }
    });

    router.post("/:lectureId/restore", requireRole("TEACHER", "ADMIN"), async (req, res, next) => {
      try {
        const lectureId = parseUuidParam(req.params.lectureId);
        const restored = await shareRecycleService.restoreLecture(
          req.auth!.user,
          lectureId,
          getClientMeta(req),
        );
        sendSuccess(req, res, restored);
      } catch (error) {
        next(error);
      }
    });

    router.get(
      "/:lectureId/share-links",
      requireRole("TEACHER", "ADMIN"),
      async (req, res, next) => {
        try {
          const lectureId = parseUuidParam(req.params.lectureId);
          const items = await shareRecycleService.listShareLinks(req.auth!.user, lectureId);
          sendSuccess(req, res, { items });
        } catch (error) {
          next(error);
        }
      },
    );

    router.post(
      "/:lectureId/share-links",
      requireRole("TEACHER", "ADMIN"),
      async (req, res, next) => {
        try {
          const lectureId = parseUuidParam(req.params.lectureId);
          const payload = CreateShareLinkRequestSchema.parse(req.body ?? {});
          const created = await shareRecycleService.createShareLink(
            req.auth!.user,
            lectureId,
            payload,
            getClientMeta(req),
          );
          sendSuccess(req, res, created, 201);
        } catch (error) {
          next(error);
        }
      },
    );

    router.delete(
      "/:lectureId/share-links/:shareLinkId",
      requireRole("TEACHER", "ADMIN"),
      async (req, res, next) => {
        try {
          const lectureId = parseUuidParam(req.params.lectureId);
          const shareLinkId = parseUuidParam(req.params.shareLinkId);
          await shareRecycleService.revokeShareLink(
            req.auth!.user,
            lectureId,
            shareLinkId,
            getClientMeta(req),
          );
          res.status(204).send();
        } catch (error) {
          next(error);
        }
      },
    );
  }

  return router;
}
