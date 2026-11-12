import type { Request, Response } from "express";
import { z } from "zod";
import type { RequestClientMeta } from "../services/auth-service.js";

const UuidSchema = z.string().uuid("Identifier must be a valid UUID.");

export function getClientMeta(req: Request): RequestClientMeta {
  return {
    requestId: req.requestId,
    ipAddress: req.ip ?? null,
    userAgent: req.header("user-agent") ?? null,
  };
}

export function sendSuccess<T>(req: Request, res: Response, data: T, statusCode = 200): void {
  res.status(statusCode).json({
    data,
    meta: {
      requestId: req.requestId,
    },
  });
}

export function parseUuidParam(rawValue: string | string[] | undefined): string {
  return UuidSchema.parse(Array.isArray(rawValue) ? rawValue[0] : rawValue);
}
