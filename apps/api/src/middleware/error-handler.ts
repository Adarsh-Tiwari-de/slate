import type { ApiErrorEnvelope } from "@slate/contracts";
import type { NextFunction, Request, Response } from "express";
import type { Logger } from "pino";
import { ZodError } from "zod";
import { AppError, zodErrorToAppError } from "../lib/errors.js";

export function notFoundHandler(req: Request, res: Response): void {
  const body: ApiErrorEnvelope = {
    error: {
      code: "NOT_FOUND",
      message: "Resource not found.",
      requestId: req.requestId,
    },
  };
  res.status(404).json(body);
}

export function createErrorHandler(logger: Logger) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    const normalized =
      err instanceof ZodError ? zodErrorToAppError(err) : err instanceof AppError ? err : null;

    if (normalized) {
      const body: ApiErrorEnvelope = {
        error: {
          code: normalized.code,
          message: normalized.message,
          ...(normalized.fields ? { fields: normalized.fields } : {}),
          requestId: req.requestId,
        },
      };
      res.status(normalized.statusCode).json(body);
      return;
    }

    logger.error(
      {
        requestId: req.requestId,
        actorUserId: req.auth?.user.id ?? null,
        method: req.method,
        path: req.path,
        errName: err instanceof Error ? err.name : "UnknownError",
      },
      "Unhandled request failure",
    );

    const body: ApiErrorEnvelope = {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected internal error occurred.",
        requestId: req.requestId,
      },
    };
    res.status(500).json(body);
  };
}
