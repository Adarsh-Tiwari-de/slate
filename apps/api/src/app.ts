import type { AppConfig } from "@slate/config";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import type { Logger } from "pino";
import { pinoHttp } from "pino-http";
import { authenticateSession, requireCsrf } from "./middleware/auth.js";
import { createErrorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { requestIdMiddleware } from "./middleware/request-id.js";
import { createAcademicsRouter } from "./routes/academics.js";
import { createAdminRouter } from "./routes/admin.js";
import { createAuthRouter } from "./routes/auth.js";
import { createHealthRouter } from "./routes/health.js";
import { createLecturesRouter } from "./routes/lectures.js";
import { createNotesRouter } from "./routes/notes.js";
import { createNotificationsRouter } from "./routes/notifications.js";
import { createRecycleBinRouter, createSharedPublicRouter } from "./routes/shared.js";
import { createTranscriptRouter } from "./routes/transcripts.js";
import type { AcademicsService } from "./services/academics-service.js";
import type { AuditService } from "./services/audit-service.js";
import type { AuthService } from "./services/auth-service.js";
import type { HealthService } from "./services/health-service.js";
import type { LecturesService } from "./services/lectures-service.js";
import type { NotesService } from "./services/notes-service.js";
import type { ProcessingService } from "./services/processing-service.js";
import type { ProvidersNotificationsService } from "./services/providers-notifications-service.js";
import type { ShareRecycleService } from "./services/share-recycle-service.js";
import type { TranscriptService } from "./services/transcript-service.js";

export interface AppDependencies {
  config: AppConfig;
  logger: Logger;
  authService: AuthService;
  auditService: AuditService;
  healthService: HealthService;
  academicsService: AcademicsService;
  lecturesService: LecturesService;
  processingService?: ProcessingService;
  transcriptService?: TranscriptService;
  notesService?: NotesService;
  shareRecycleService?: ShareRecycleService;
  providersNotificationsService?: ProvidersNotificationsService;
  enableRequestLogging?: boolean;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();
  const { config } = deps;

  app.set("trust proxy", config.trustProxy);

  app.use(requestIdMiddleware);
  if (deps.enableRequestLogging !== false) {
    app.use(
      pinoHttp({
        logger: deps.logger,
        genReqId: (req) => req.requestId,
        customLogLevel: (_req, res, err) => {
          if (err || res.statusCode >= 500) return "error";
          if (res.statusCode >= 400) return "warn";
          return "info";
        },
      }),
    );
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "data:"],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );

  app.use(
    cors({
      origin: new URL(config.appOrigin).origin,
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      allowedHeaders: ["Content-Type", "X-CSRF-Token", "X-Request-Id"],
    }),
  );

  app.use(express.json({ limit: "256kb" }));
  app.use(cookieParser());

  app.use(authenticateSession(deps.authService, config.sessionCookieName));
  app.use(
    requireCsrf({
      allowedOrigin: config.appOrigin,
      sessionSecret: config.sessionSecret,
    }),
  );

  const healthRouter = createHealthRouter(deps.healthService);
  app.use("/health", healthRouter);
  app.use("/api/v1/health", healthRouter);

  app.use(
    "/api/v1/auth",
    createAuthRouter(deps.authService, {
      sessionCookieName: config.sessionCookieName,
      cookieSecure: config.cookieSecure,
      passwordMinLength: config.passwordMinLength,
      loginRateLimitWindowMs: config.loginRateLimitWindowMs,
      loginRateLimitMax: config.loginRateLimitMax,
    }),
  );

  if (deps.shareRecycleService) {
    app.use("/api/v1/shared", createSharedPublicRouter(deps.shareRecycleService));
    app.use("/api/v1/recycle-bin", createRecycleBinRouter(deps.shareRecycleService));
  }

  if (deps.providersNotificationsService) {
    app.use("/api/v1/notifications", createNotificationsRouter(deps.providersNotificationsService));
  }

  app.use("/api/v1/academics", createAcademicsRouter(deps.academicsService));
  app.use("/api/v1/lectures", createNotesRouter(deps.notesService));
  app.use("/api/v1/lectures", createTranscriptRouter(deps.transcriptService));
  app.use(
    "/api/v1/lectures",
    createLecturesRouter(
      deps.lecturesService,
      deps.processingService,
      deps.transcriptService,
      deps.notesService,
      deps.shareRecycleService,
    ),
  );

  app.use(
    "/api/v1/admin",
    createAdminRouter({
      auditService: deps.auditService,
      healthService: deps.healthService,
      academicsService: deps.academicsService,
      processingService: deps.processingService,
      shareRecycleService: deps.shareRecycleService,
      providersNotificationsService: deps.providersNotificationsService,
      passwordMinLength: config.passwordMinLength,
    }),
  );

  app.use(notFoundHandler);
  app.use(createErrorHandler(deps.logger));

  return app;
}
