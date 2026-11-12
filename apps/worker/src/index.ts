import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseAppConfig } from "@slate/config";
import { createDatabaseConnection } from "@slate/database";
import { createAudioProviderSuite } from "@slate/providers";
import { LocalDiskStorageAdapter } from "@slate/storage";
import { config as loadDotenv } from "dotenv";
import pino from "pino";
import { RealAudioPipelineProcessor } from "./audio-pipeline-processor.js";
import { SlateProcessingWorker } from "./processing-worker.js";
import { RetentionPurgeService } from "./retention-purge.js";

async function startWorker(): Promise<void> {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  loadDotenv({ path: path.resolve(__dirname, "../../../.env") });
  loadDotenv({ path: path.resolve(__dirname, "../.env") });

  const config = parseAppConfig(process.env);
  const logger = pino({
    name: "slate-worker",
    level: config.logLevel,
    redact: {
      paths: ["password", "token", "secret", "openaiApiKey", "DATABASE_URL", "REDIS_URL"],
      censor: "[REDACTED]",
    },
  });

  const db = createDatabaseConnection(config.databaseUrl);
  const storageRoot = path.resolve(__dirname, "../../..", config.storageRoot);
  const storage = new LocalDiskStorageAdapter(storageRoot);
  const providers = createAudioProviderSuite(config);

  const processor = new RealAudioPipelineProcessor({
    prisma: db.prisma,
    storage,
    config,
    preprocessor: providers.preprocessor,
    sttProvider: providers.sttProvider,
    diarizationProvider: providers.diarizationProvider,
    notesProvider: providers.notesProvider,
    logger,
  });

  const worker = new SlateProcessingWorker(db.prisma, processor, logger, {
    redisUrl: config.redisUrl,
    queuePrefix: config.queuePrefix,
    concurrency: config.workerConcurrency,
    maxAttempts: config.processingMaxAttempts,
    outboxPollIntervalMs: config.outboxPollIntervalMs,
  });

  await worker.start();

  const retentionPurge = new RetentionPurgeService(db.prisma, storage, logger);
  const stopRetentionSweep = retentionPurge.startPeriodicSweep();

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, "Shutting down Slate worker");
    stopRetentionSweep();
    try {
      await worker.stop();
      await db.disconnect();
    } finally {
      process.exit(0);
    }
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

startWorker().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : "Failed to start Slate worker.");
  process.exit(1);
});
