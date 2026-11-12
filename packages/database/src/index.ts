import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import {
  AudioLanguageHint,
  EnrollmentStatus,
  LectureAssetKind,
  LectureProcessingStatus,
  LecturePublicationStatus,
  OutboxEventStatus,
  Prisma,
  PrismaClient,
  ProcessingRunStatus,
  ProcessingTriggerType,
  ProviderType,
  TranscriptLanguageMode,
  TranscriptSource,
  TranscriptSpeakerKind,
  TranscriptVersionStatus,
  UploadSessionStatus,
  UserRole,
  UserStatus,
} from "./generated/prisma/client.js";

export {
  AudioLanguageHint,
  EnrollmentStatus,
  LectureAssetKind,
  LectureProcessingStatus,
  LecturePublicationStatus,
  OutboxEventStatus,
  Prisma,
  PrismaClient,
  ProcessingRunStatus,
  ProcessingTriggerType,
  ProviderType,
  TranscriptLanguageMode,
  TranscriptSource,
  TranscriptSpeakerKind,
  TranscriptVersionStatus,
  UploadSessionStatus,
  UserRole,
  UserStatus,
};
export type {
  AuditEvent,
  Course,
  Lecture,
  LectureAsset,
  Notification,
  OutboxEvent,
  ProcessingRun,
  ProviderConfig,
  Semester,
  Session,
  StudentEnrollment,
  Subject,
  TeacherAssignment,
  TranscriptSegment,
  TranscriptSpeaker,
  TranscriptVersion,
  NotesVersion,
  NotesSource,
  NotesVersionStatus,
  ShareLink,
  UploadSession,
  User,
} from "./generated/prisma/client.js";

export interface DatabaseConnection {
  prisma: PrismaClient;
  pool: pg.Pool;
  disconnect: () => Promise<void>;
}

export function createDatabaseConnection(databaseUrl: string): DatabaseConnection {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  return {
    prisma,
    pool,
    disconnect: async () => {
      await prisma.$disconnect();
      await pool.end();
    },
  };
}
