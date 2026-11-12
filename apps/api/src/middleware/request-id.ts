import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";

const SAFE_REQUEST_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header("x-request-id");
  const requestId = incoming && SAFE_REQUEST_ID_RE.test(incoming) ? incoming : crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader("x-request-id", requestId);
  next();
}
