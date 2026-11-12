import os from "node:os";
import path from "node:path";
import process from "node:process";
import { config as loadDotenv } from "dotenv";

loadDotenv({ path: path.resolve(process.cwd(), ".env") });

export const E2E_API_PORT = "4010";
export const E2E_WEB_PORT = "5179";
export const E2E_ORIGIN = `http://127.0.0.1:${E2E_WEB_PORT}`;
export const E2E_STORAGE_ROOT = path.join(os.tmpdir(), "slate-e2e-storage");
export const E2E_QUEUE_PREFIX = "slate_e2e";

export const e2eSharedEnv: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  ),
  NODE_ENV: "development",
  LOG_LEVEL: "warn",
  API_HOST: "127.0.0.1",
  API_PORT: E2E_API_PORT,
  APP_ORIGIN: E2E_ORIGIN,
  COOKIE_SECURE: "false",
  LOGIN_RATE_LIMIT_MAX: "200",
  STORAGE_ROOT: E2E_STORAGE_ROOT,
  QUEUE_PREFIX: E2E_QUEUE_PREFIX,
  OUTBOX_POLL_INTERVAL_MS: "250",
  WORKER_CONCURRENCY: "2",
  PROCESSING_MAX_ATTEMPTS: "2",
  STT_PROVIDER: "mock",
  DIARIZATION_PROVIDER: "none",
  NOTES_PROVIDER: "mock",
  VITE_API_PROXY_TARGET: `http://127.0.0.1:${E2E_API_PORT}`,
};
