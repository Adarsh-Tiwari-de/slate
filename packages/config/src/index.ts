import { z } from "zod";

const DEV_DEFAULT_SECRET_SENTINEL = "dev-only-replace-this-session-secret-min-32-chars";

function parseBooleanFlag(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined || value.trim() === "") {
    return defaultValue;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === "true" || normalized === "1" || normalized === "yes") {
    return true;
  }
  if (normalized === "false" || normalized === "0" || normalized === "no") {
    return false;
  }
  throw new Error(`Invalid boolean value: "${value}"`);
}

export function parseTrustProxySetting(value: string | undefined): boolean | number {
  if (value === undefined || value.trim() === "") {
    return false;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === "true") {
    return true;
  }
  if (normalized === "false") {
    return false;
  }
  if (/^\d+$/.test(normalized)) {
    const hops = Number.parseInt(normalized, 10);
    if (hops >= 0 && hops <= 10) {
      return hops;
    }
  }
  throw new Error("TRUST_PROXY must be 'true', 'false', or an integer between 0 and 10.");
}

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  API_HOST: z.string().trim().min(1).default("127.0.0.1"),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  APP_ORIGIN: z.string().trim().url().default("http://localhost:5173"),
  TRUST_PROXY: z.string().optional(),
  DATABASE_URL: z
    .string()
    .trim()
    .min(1, "DATABASE_URL is required.")
    .refine(
      (val) => val.startsWith("postgresql://") || val.startsWith("postgres://"),
      "DATABASE_URL must be a PostgreSQL connection URL.",
    ),
  REDIS_URL: z
    .string()
    .trim()
    .min(1, "REDIS_URL is required.")
    .refine(
      (val) => val.startsWith("redis://") || val.startsWith("rediss://"),
      "REDIS_URL must be a Redis connection URL.",
    ),
  SESSION_COOKIE_NAME: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/, "SESSION_COOKIE_NAME may contain only letters, digits, _ and -.")
    .default("slate_sid"),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters long."),
  SESSION_IDLE_TTL_MINUTES: z.coerce.number().int().min(5).max(10080).default(480),
  SESSION_ABSOLUTE_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(24),
  COOKIE_SECURE: z.string().optional(),
  LOGIN_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3600000).default(900000),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().min(3).max(500).default(10),
  PASSWORD_MIN_LENGTH: z.coerce.number().int().min(10).max(128).default(12),
  STORAGE_ROOT: z.string().trim().min(1).default("./storage"),
  MAX_AUDIO_UPLOAD_BYTES: z.coerce.number().int().positive().default(524288000),
  MAX_AUDIO_DURATION_SECONDS: z.coerce.number().int().positive().max(7200).default(7200),
  TRASH_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  STUDENT_AUDIO_PLAYBACK_ENABLED: z.string().optional(),
  FFMPEG_PATH: z.string().trim().min(1).default("ffmpeg"),
  FFPROBE_PATH: z.string().trim().min(1).default("ffprobe"),
  QUEUE_PREFIX: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/, "QUEUE_PREFIX may contain only letters, digits, _ and -.")
    .default("slate"),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(2),
  PROCESSING_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
  OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(100).max(60000).default(1500),
  STT_PROVIDER: z.enum(["mock", "openai", "whisper_cli"]).default("mock"),
  DIARIZATION_PROVIDER: z.enum(["mock", "none", "pyannote_http"]).default("mock"),
  NOTES_PROVIDER: z.enum(["mock", "openai", "ollama"]).default("mock"),
  PREPROCESSING_DENOISE_ENABLED: z.string().optional(),
  PREPROCESSING_CHUNK_SECONDS: z.coerce.number().int().min(10).max(3600).default(600),
  PREPROCESSING_CHUNK_OVERLAP_SECONDS: z.coerce.number().int().min(0).max(30).default(5),
  OPENAI_API_KEY: z.string().trim().min(1).optional(),
  OPENAI_BASE_URL: z.string().trim().url().default("https://api.openai.com/v1"),
  OPENAI_STT_MODEL: z.string().trim().min(1).default("gpt-4o-transcribe"),
  OPENAI_NOTES_MODEL: z.string().trim().min(1).default("gpt-4o-mini"),
  WHISPER_CLI_PATH: z.string().trim().min(1).default("whisper"),
  WHISPER_MODEL: z.string().trim().min(1).default("medium"),
  DIARIZATION_SERVICE_URL: z.string().trim().url().optional(),
  OLLAMA_BASE_URL: z.string().trim().url().default("http://127.0.0.1:11434"),
  OLLAMA_MODEL: z.string().trim().min(1).default("llama3.1"),
});

export interface AppConfig {
  nodeEnv: "development" | "test" | "production";
  logLevel: "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent";
  apiHost: string;
  apiPort: number;
  appOrigin: string;
  trustProxy: boolean | number;
  databaseUrl: string;
  redisUrl: string;
  sessionCookieName: string;
  sessionSecret: string;
  sessionIdleTtlMinutes: number;
  sessionAbsoluteTtlHours: number;
  cookieSecure: boolean;
  loginRateLimitWindowMs: number;
  loginRateLimitMax: number;
  passwordMinLength: number;
  storageRoot: string;
  maxAudioUploadBytes: number;
  maxAudioDurationSeconds: number;
  trashRetentionDays: number;
  studentAudioPlaybackEnabled: boolean;
  ffmpegPath: string;
  ffprobePath: string;
  queuePrefix: string;
  workerConcurrency: number;
  processingMaxAttempts: number;
  outboxPollIntervalMs: number;
  sttProvider: "mock" | "openai" | "whisper_cli";
  diarizationProvider: "mock" | "none" | "pyannote_http";
  notesProvider: "mock" | "openai" | "ollama";
  preprocessingDenoiseEnabled: boolean;
  preprocessingChunkSeconds: number;
  preprocessingChunkOverlapSeconds: number;
  openaiApiKey?: string;
  openaiBaseUrl: string;
  openaiSttModel: string;
  openaiNotesModel: string;
  whisperCliPath: string;
  whisperModel: string;
  diarizationServiceUrl?: string;
  ollamaBaseUrl: string;
  ollamaModel: string;
}

export function parseAppConfig(rawEnv: Record<string, string | undefined>): AppConfig {
  const parsed = rawEnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const issuePaths = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid application environment configuration: ${issuePaths}`);
  }

  const data = parsed.data;
  const isProd = data.NODE_ENV === "production";

  if (isProd && data.SESSION_SECRET === DEV_DEFAULT_SECRET_SENTINEL) {
    throw new Error("SESSION_SECRET must not use the development placeholder in production.");
  }

  const cookieSecure = parseBooleanFlag(data.COOKIE_SECURE, isProd);
  if (isProd && !cookieSecure) {
    throw new Error("COOKIE_SECURE must be true in production.");
  }

  const trustProxy = parseTrustProxySetting(data.TRUST_PROXY);
  const studentAudioPlaybackEnabled = parseBooleanFlag(data.STUDENT_AUDIO_PLAYBACK_ENABLED, false);
  const preprocessingDenoiseEnabled = parseBooleanFlag(data.PREPROCESSING_DENOISE_ENABLED, true);

  return {
    nodeEnv: data.NODE_ENV,
    logLevel: data.LOG_LEVEL,
    apiHost: data.API_HOST,
    apiPort: data.API_PORT,
    appOrigin: data.APP_ORIGIN,
    trustProxy,
    databaseUrl: data.DATABASE_URL,
    redisUrl: data.REDIS_URL,
    sessionCookieName: data.SESSION_COOKIE_NAME,
    sessionSecret: data.SESSION_SECRET,
    sessionIdleTtlMinutes: data.SESSION_IDLE_TTL_MINUTES,
    sessionAbsoluteTtlHours: data.SESSION_ABSOLUTE_TTL_HOURS,
    cookieSecure,
    loginRateLimitWindowMs: data.LOGIN_RATE_LIMIT_WINDOW_MS,
    loginRateLimitMax: data.LOGIN_RATE_LIMIT_MAX,
    passwordMinLength: data.PASSWORD_MIN_LENGTH,
    storageRoot: data.STORAGE_ROOT,
    maxAudioUploadBytes: data.MAX_AUDIO_UPLOAD_BYTES,
    maxAudioDurationSeconds: data.MAX_AUDIO_DURATION_SECONDS,
    trashRetentionDays: data.TRASH_RETENTION_DAYS,
    studentAudioPlaybackEnabled,
    ffmpegPath: data.FFMPEG_PATH,
    ffprobePath: data.FFPROBE_PATH,
    queuePrefix: data.QUEUE_PREFIX,
    workerConcurrency: data.WORKER_CONCURRENCY,
    processingMaxAttempts: data.PROCESSING_MAX_ATTEMPTS,
    outboxPollIntervalMs: data.OUTBOX_POLL_INTERVAL_MS,
    sttProvider: data.STT_PROVIDER,
    diarizationProvider: data.DIARIZATION_PROVIDER,
    notesProvider: data.NOTES_PROVIDER,
    preprocessingDenoiseEnabled,
    preprocessingChunkSeconds: data.PREPROCESSING_CHUNK_SECONDS,
    preprocessingChunkOverlapSeconds: data.PREPROCESSING_CHUNK_OVERLAP_SECONDS,
    openaiApiKey: data.OPENAI_API_KEY,
    openaiBaseUrl: data.OPENAI_BASE_URL,
    openaiSttModel: data.OPENAI_STT_MODEL,
    openaiNotesModel: data.OPENAI_NOTES_MODEL,
    whisperCliPath: data.WHISPER_CLI_PATH,
    whisperModel: data.WHISPER_MODEL,
    diarizationServiceUrl: data.DIARIZATION_SERVICE_URL,
    ollamaBaseUrl: data.OLLAMA_BASE_URL,
    ollamaModel: data.OLLAMA_MODEL,
  };
}

const seedEnvSchema = z.object({
  SEED_ADMIN_EMAIL: z
    .string()
    .trim()
    .email()
    .transform((val) => val.toLowerCase()),
  SEED_ADMIN_NAME: z.string().trim().min(1).max(120),
  SEED_ADMIN_PASSWORD: z.string().min(12).max(256),
});

export interface SeedAdminConfig {
  email: string;
  displayName: string;
  password: string;
}

export function parseSeedAdminConfig(rawEnv: Record<string, string | undefined>): SeedAdminConfig {
  const parsed = seedEnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const issuePaths = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "seed"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid seed admin environment variables: ${issuePaths}`);
  }
  return {
    email: parsed.data.SEED_ADMIN_EMAIL,
    displayName: parsed.data.SEED_ADMIN_NAME,
    password: parsed.data.SEED_ADMIN_PASSWORD,
  };
}
