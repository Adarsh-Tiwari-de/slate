import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseAppConfig } from "@slate/config";
import { createDatabaseConnection } from "@slate/database";
import { LocalDiskStorageAdapter } from "@slate/storage";
import { config as loadDotenv } from "dotenv";
import { Redis } from "ioredis";
import { createApp } from "./app.js";
import { FfprobeAudioInspector } from "./lib/audio-inspection.js";
import { createLogger } from "./lib/logger.js";
import { RedisBullmqProcessingQueueClient } from "./lib/processing-queue.js";
import { PrismaAcademicsStore } from "./persistence/prisma-academics-store.js";
import { PrismaLecturesStore } from "./persistence/prisma-lectures-store.js";
import { PrismaProcessingStore } from "./persistence/prisma-processing-store.js";
import { PrismaNotesStore } from "./persistence/prisma-notes-store.js";
import { PrismaProvidersNotificationsStore } from "./persistence/prisma-providers-notifications-store.js";
import { PrismaShareRecycleStore } from "./persistence/prisma-share-recycle-store.js";
import { PrismaTranscriptStore } from "./persistence/prisma-transcript-store.js";
import {
  PostgresRedisHealthProbe,
  PrismaAuditStore,
  PrismaAuthStore,
} from "./persistence/prisma-stores.js";
import { AcademicsService } from "./services/academics-service.js";
import { AuditService } from "./services/audit-service.js";
import { AuthService } from "./services/auth-service.js";
import { HealthService } from "./services/health-service.js";
import { LecturesService } from "./services/lectures-service.js";
import { NotesService } from "./services/notes-service.js";
import { ProcessingService } from "./services/processing-service.js";
import { ProvidersNotificationsService } from "./services/providers-notifications-service.js";
import { ShareRecycleService } from "./services/share-recycle-service.js";
import { TranscriptService } from "./services/transcript-service.js";

async function startServer(): Promise<void> {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  loadDotenv({ path: path.resolve(__dirname, "../../../.env") });
  loadDotenv({ path: path.resolve(__dirname, "../.env") });

  const config = parseAppConfig(process.env);
  const logger = createLogger(config.logLevel);

  const db = createDatabaseConnection(config.databaseUrl);
  const redis = new Redis(config.redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 2000,
    retryStrategy: () => null,
  });

  const auditStore = new PrismaAuditStore(db.prisma);
  const authStore = new PrismaAuthStore(db.prisma);
  const academicsStore = new PrismaAcademicsStore(db.prisma);
  const lecturesStore = new PrismaLecturesStore(db.prisma);
  const processingStore = new PrismaProcessingStore(db.prisma);
  const queueClient = new RedisBullmqProcessingQueueClient({
    redisUrl: config.redisUrl,
    queuePrefix: config.queuePrefix,
    maxAttempts: config.processingMaxAttempts,
    logger,
  });
  const storageRoot = path.resolve(__dirname, "../../..", config.storageRoot);
  const storage = new LocalDiskStorageAdapter(storageRoot);
  const audioInspector = new FfprobeAudioInspector(config.ffprobePath);
  const auditService = new AuditService(auditStore);
  const academicsService = new AcademicsService(academicsStore, auditService);
  const processingService = new ProcessingService(
    processingStore,
    queueClient,
    auditService,
    logger,
  );
  const transcriptStore = new PrismaTranscriptStore(db.prisma);
  const transcriptService = new TranscriptService(transcriptStore, auditService);
  const notesStore = new PrismaNotesStore(db.prisma);
  const notesService = new NotesService(notesStore, auditService, processingService);
  const shareRecycleStore = new PrismaShareRecycleStore(db.prisma);
  const shareRecycleService = new ShareRecycleService(shareRecycleStore, storage, auditService, {
    appOrigin: config.appOrigin,
    trashRetentionDays: config.trashRetentionDays,
  });
  const providersNotificationsStore = new PrismaProvidersNotificationsStore(db.prisma);
  const providersNotificationsService = new ProvidersNotificationsService(
    providersNotificationsStore,
    auditService,
    {
      env: process.env,
      ffmpegPath: config.ffmpegPath,
      whisperCliPath: config.whisperCliPath,
      openaiBaseUrl: config.openaiBaseUrl,
      diarizationServiceUrl: config.diarizationServiceUrl,
      ollamaBaseUrl: config.ollamaBaseUrl,
    },
  );
  const lecturesService = new LecturesService(
    lecturesStore,
    storage,
    audioInspector,
    auditService,
    {
      maxAudioUploadBytes: config.maxAudioUploadBytes,
      maxAudioDurationSeconds: config.maxAudioDurationSeconds,
      studentAudioPlaybackEnabled: config.studentAudioPlaybackEnabled,
    },
    processingService,
  );
  const authService = new AuthService(authStore, auditService, {
    sessionSecret: config.sessionSecret,
    sessionIdleTtlMinutes: config.sessionIdleTtlMinutes,
    sessionAbsoluteTtlHours: config.sessionAbsoluteTtlHours,
  });
  const healthService = new HealthService(new PostgresRedisHealthProbe(db.prisma, redis));

  const app = createApp({
    config,
    logger,
    authService,
    auditService,
    healthService,
    academicsService,
    lecturesService,
    processingService,
    transcriptService,
    notesService,
    shareRecycleService,
    providersNotificationsService,
  });

  const server = app.listen(config.apiPort, config.apiHost, () => {
    logger.info(
      { host: config.apiHost, port: config.apiPort, env: config.nodeEnv },
      "Slate API server listening",
    );
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Shutting down Slate API server");
    server.close(async () => {
      try {
        await queueClient.close();
        redis.disconnect();
        await db.disconnect();
      } finally {
        process.exit(0);
      }
    });
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

startServer().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : "Failed to start Slate API server.");
  process.exit(1);
});
