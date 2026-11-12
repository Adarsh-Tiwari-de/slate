import type {
  LectureProcessingStatus,
  LecturePublicationStatus,
  ShareLinkDto,
} from "@slate/contracts";
import type { PrismaClient } from "@slate/database";
import type {
  ShareRecycleStore,
  StoredLectureLifecycleTarget,
  StoredPublicSharedLectureRecord,
  StoredTrashedLectureRecord,
} from "../services/share-recycle-service.js";
import { LECTURE_SUMMARY_INCLUDE, toLectureSummaryDto } from "./prisma-lectures-store.js";
import { PrismaNotesStore } from "./prisma-notes-store.js";
import { PrismaTranscriptStore } from "./prisma-transcript-store.js";

function toShareLinkDto(row: {
  id: string;
  lectureId: string;
  label: string | null;
  tokenPrefix: string;
  createdByUserId: string;
  createdBy: { displayName: string };
  createdAt: Date;
  revokedAt: Date | null;
  expiresAt: Date | null;
  lastAccessedAt: Date | null;
  accessCount: bigint;
}): ShareLinkDto {
  return {
    id: row.id,
    lectureId: row.lectureId,
    label: row.label,
    tokenPrefix: row.tokenPrefix,
    createdByUserId: row.createdByUserId,
    createdByName: row.createdBy.displayName,
    createdAt: row.createdAt.toISOString(),
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    lastAccessedAt: row.lastAccessedAt ? row.lastAccessedAt.toISOString() : null,
    accessCount: Number(row.accessCount),
  };
}

export class PrismaShareRecycleStore implements ShareRecycleStore {
  private readonly transcriptStore: PrismaTranscriptStore;
  private readonly notesStore: PrismaNotesStore;

  constructor(private readonly prisma: PrismaClient) {
    this.transcriptStore = new PrismaTranscriptStore(prisma);
    this.notesStore = new PrismaNotesStore(prisma);
  }

  async findLectureTarget(lectureId: string): Promise<StoredLectureLifecycleTarget | null> {
    const row = await this.prisma.lecture.findUnique({
      where: { id: lectureId },
      select: {
        id: true,
        ownerTeacherId: true,
        subjectId: true,
        courseId: true,
        semesterId: true,
        processingStatus: true,
        publicationStatus: true,
        preTrashPublicationStatus: true,
        deletedAt: true,
        purgeAfter: true,
        assets: { select: { storageKey: true } },
      },
    });
    if (!row) {
      return null;
    }

    return {
      id: row.id,
      ownerTeacherId: row.ownerTeacherId,
      subjectId: row.subjectId,
      courseId: row.courseId,
      semesterId: row.semesterId,
      processingStatus: row.processingStatus as LectureProcessingStatus,
      publicationStatus: row.publicationStatus as LecturePublicationStatus,
      preTrashPublicationStatus: row.preTrashPublicationStatus as LecturePublicationStatus | null,
      deletedAt: row.deletedAt,
      purgeAfter: row.purgeAfter,
      assetStorageKeys: row.assets.map((asset) => asset.storageKey),
    };
  }

  async listShareLinks(lectureId: string): Promise<ShareLinkDto[]> {
    const rows = await this.prisma.shareLink.findMany({
      where: { lectureId },
      orderBy: [{ createdAt: "desc" }],
      include: {
        createdBy: { select: { displayName: true } },
      },
    });
    return rows.map(toShareLinkDto);
  }

  async findShareLinkById(lectureId: string, shareLinkId: string): Promise<ShareLinkDto | null> {
    const row = await this.prisma.shareLink.findFirst({
      where: { id: shareLinkId, lectureId },
      include: {
        createdBy: { select: { displayName: true } },
      },
    });
    return row ? toShareLinkDto(row) : null;
  }

  async createShareLink(input: {
    id: string;
    lectureId: string;
    tokenHash: string;
    tokenPrefix: string;
    label: string | null;
    createdByUserId: string;
    expiresAt: Date | null;
  }): Promise<ShareLinkDto> {
    const row = await this.prisma.shareLink.create({
      data: {
        id: input.id,
        lectureId: input.lectureId,
        tokenHash: input.tokenHash,
        tokenPrefix: input.tokenPrefix,
        label: input.label,
        createdByUserId: input.createdByUserId,
        expiresAt: input.expiresAt,
      },
      include: {
        createdBy: { select: { displayName: true } },
      },
    });
    return toShareLinkDto(row);
  }

  async revokeShareLink(input: {
    shareLinkId: string;
    revokedById: string;
    revokedAt: Date;
  }): Promise<ShareLinkDto> {
    const row = await this.prisma.shareLink.update({
      where: { id: input.shareLinkId },
      data: {
        revokedById: input.revokedById,
        revokedAt: input.revokedAt,
      },
      include: {
        createdBy: { select: { displayName: true } },
      },
    });
    return toShareLinkDto(row);
  }

  async findPublicSharedLectureByTokenHash(
    tokenHash: string,
  ): Promise<StoredPublicSharedLectureRecord | null> {
    const link = await this.prisma.shareLink.findUnique({
      where: { tokenHash },
      include: {
        lecture: {
          include: LECTURE_SUMMARY_INCLUDE,
        },
      },
    });
    if (!link) {
      return null;
    }

    const summary = toLectureSummaryDto(link.lecture);
    const isActivePublished =
      link.revokedAt === null &&
      (link.expiresAt === null || link.expiresAt.getTime() > Date.now()) &&
      link.lecture.deletedAt === null &&
      link.lecture.publicationStatus === "PUBLISHED";

    if (!isActivePublished) {
      return {
        shareLinkId: link.id,
        revokedAt: link.revokedAt,
        expiresAt: link.expiresAt,
        lecture: {
          ...summary,
          deletedAt: link.lecture.deletedAt,
          activeTranscriptVersionId: link.lecture.activeTranscriptVersionId,
          activeNotesVersionId: link.lecture.activeNotesVersionId,
        },
        transcript: null,
        notes: null,
      };
    }

    const [transcript, notes] = await Promise.all([
      this.transcriptStore.findTranscriptDetail(
        link.lecture.id,
        link.lecture.activeTranscriptVersionId ?? undefined,
      ),
      this.notesStore.findNotesDetail(
        link.lecture.id,
        link.lecture.activeNotesVersionId ?? undefined,
      ),
    ]);

    return {
      shareLinkId: link.id,
      revokedAt: link.revokedAt,
      expiresAt: link.expiresAt,
      lecture: {
        ...summary,
        deletedAt: link.lecture.deletedAt,
        activeTranscriptVersionId: link.lecture.activeTranscriptVersionId,
        activeNotesVersionId: link.lecture.activeNotesVersionId,
      },
      transcript,
      notes,
    };
  }

  async recordShareLinkAccess(shareLinkId: string, accessedAt: Date): Promise<void> {
    await this.prisma.shareLink.update({
      where: { id: shareLinkId },
      data: {
        lastAccessedAt: accessedAt,
        accessCount: { increment: 1n },
      },
    });
  }

  async trashLecture(input: {
    lectureId: string;
    deletedById: string;
    deletedAt: Date;
    purgeAfter: Date;
    preTrashPublicationStatus: LecturePublicationStatus;
  }): Promise<void> {
    await this.prisma.lecture.update({
      where: { id: input.lectureId },
      data: {
        preTrashPublicationStatus: input.preTrashPublicationStatus,
        publicationStatus: "TRASHED",
        deletedById: input.deletedById,
        deletedAt: input.deletedAt,
        purgeAfter: input.purgeAfter,
      },
    });
  }

  async listTrashedLectures(filter: {
    ownerTeacherId?: string;
  }): Promise<StoredTrashedLectureRecord[]> {
    const rows = await this.prisma.lecture.findMany({
      where: {
        publicationStatus: "TRASHED",
        deletedAt: { not: null },
        ...(filter.ownerTeacherId ? { ownerTeacherId: filter.ownerTeacherId } : {}),
      },
      include: LECTURE_SUMMARY_INCLUDE,
      orderBy: [{ deletedAt: "desc" }],
    });

    return rows.flatMap((row) => {
      if (!row.deletedAt) {
        return [];
      }
      return [
        {
          summary: toLectureSummaryDto(row),
          deletedAt: row.deletedAt,
          purgeAfter: row.purgeAfter ?? row.deletedAt,
          preTrashPublicationStatus:
            row.preTrashPublicationStatus as LecturePublicationStatus | null,
        },
      ];
    });
  }

  async restoreLecture(input: {
    lectureId: string;
    restoredStatus: Exclude<LecturePublicationStatus, "TRASHED">;
  }) {
    const row = await this.prisma.lecture.update({
      where: { id: input.lectureId },
      data: {
        publicationStatus: input.restoredStatus,
        deletedAt: null,
        deletedById: null,
        purgeAfter: null,
        preTrashPublicationStatus: null,
      },
      include: LECTURE_SUMMARY_INCLUDE,
    });
    return toLectureSummaryDto(row);
  }

  async permanentlyDeleteLecture(lectureId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // NotesVersion holds a RESTRICT reference to TranscriptVersion; delete notes first.
      await tx.notesVersion.deleteMany({ where: { lectureId } });
      await tx.transcriptVersion.deleteMany({ where: { lectureId } });
      await tx.lecture.delete({ where: { id: lectureId } });
    });
  }
}
