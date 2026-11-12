import type { PrismaClient } from "@slate/database";
import type { StorageAdapter } from "@slate/storage";
import type { Logger } from "pino";

export interface RetentionPurgeSweepResult {
  inspected: number;
  purged: number;
  failed: number;
}

export class RetentionPurgeService {
  private readonly batchSize: number;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly storage: StorageAdapter,
    private readonly logger: Logger,
    options?: { batchSize?: number },
  ) {
    this.batchSize = options?.batchSize ?? 50;
  }

  async runOnce(now = new Date()): Promise<RetentionPurgeSweepResult> {
    const expiredLectures = await this.prisma.lecture.findMany({
      where: {
        publicationStatus: "TRASHED",
        deletedAt: { not: null },
        purgeAfter: { lte: now },
      },
      orderBy: [{ purgeAfter: "asc" }],
      take: this.batchSize,
      select: {
        id: true,
        purgeAfter: true,
        assets: {
          select: {
            storageKey: true,
          },
        },
      },
    });

    let purged = 0;
    let failed = 0;

    for (const lecture of expiredLectures) {
      try {
        // Delete stored audio artifacts first so an unexpected storage error keeps DB state intact for retry.
        for (const asset of lecture.assets) {
          await this.storage.deleteObject(asset.storageKey);
        }

        await this.prisma.$transaction(async (tx) => {
          // NotesVersion holds a RESTRICT FK to TranscriptVersion; delete notes before transcripts/lecture.
          await tx.notesVersion.deleteMany({ where: { lectureId: lecture.id } });
          await tx.transcriptVersion.deleteMany({ where: { lectureId: lecture.id } });
          await tx.lecture.delete({ where: { id: lecture.id } });
          await tx.auditEvent.create({
            data: {
              actorUserId: null,
              action: "LECTURE_PERMANENTLY_PURGED",
              resourceType: "lecture",
              resourceId: lecture.id,
              metadata: {
                source: "retention_worker",
                deletedAssetCount: lecture.assets.length,
                purgeAfter: lecture.purgeAfter?.toISOString() ?? null,
              },
            },
          });
        });

        purged += 1;
        this.logger.info(
          { lectureId: lecture.id, deletedAssetCount: lecture.assets.length },
          "Permanently purged expired trashed lecture",
        );
      } catch (err) {
        failed += 1;
        this.logger.warn(
          {
            lectureId: lecture.id,
            error: err instanceof Error ? err.message : "Unknown retention purge error",
          },
          "Retention purge deferred after storage/database error; will retry on next sweep",
        );
      }
    }

    return {
      inspected: expiredLectures.length,
      purged,
      failed,
    };
  }

  startPeriodicSweep(intervalMs = 60 * 60 * 1000): () => void {
    const triggerSweep = () => {
      void this.runOnce().catch((err: unknown) => {
        this.logger.warn(
          { error: err instanceof Error ? err.message : "Unknown error" },
          "Scheduled retention purge sweep failed",
        );
      });
    };

    triggerSweep();
    const timer = setInterval(triggerSweep, intervalMs);
    timer.unref();

    return () => {
      clearInterval(timer);
    };
  }
}
