import type { LecturePublicationStatus, LectureSummaryDto, ShareLinkDto } from "@slate/contracts";
import type {
  ShareRecycleStore,
  StoredLectureLifecycleTarget,
  StoredPublicSharedLectureRecord,
  StoredTrashedLectureRecord,
} from "../services/share-recycle-service.js";
import type { InMemoryNotesStore } from "./in-memory-notes-store.js";
import type { TestAuthStore, TestLecturesStore } from "./in-memory-test-doubles.js";
import type { InMemoryTranscriptStore } from "./in-memory-transcript-store.js";

interface StoredLink {
  dto: ShareLinkDto;
  tokenHash: string;
}

export class InMemoryShareRecycleStore implements ShareRecycleStore {
  public readonly shareLinks = new Map<string, StoredLink>();
  private readonly preTrashByLectureId = new Map<string, LecturePublicationStatus>();

  constructor(
    private readonly authStore: TestAuthStore,
    private readonly lecturesStore: TestLecturesStore,
    private readonly transcriptStore: InMemoryTranscriptStore,
    private readonly notesStore: InMemoryNotesStore,
  ) {}

  async findLectureTarget(lectureId: string): Promise<StoredLectureLifecycleTarget | null> {
    const item = this.lecturesStore.lectures.get(lectureId);
    if (!item) return null;
    return {
      id: item.summary.id,
      ownerTeacherId: item.summary.ownerTeacherId,
      subjectId: item.summary.subjectId,
      courseId: item.summary.courseId,
      semesterId: item.summary.semesterId,
      processingStatus: item.summary.processingStatus,
      publicationStatus: item.summary.publicationStatus,
      preTrashPublicationStatus: this.preTrashByLectureId.get(lectureId) ?? null,
      deletedAt: item.deletedAt,
      purgeAfter: item.purgeAfter,
      assetStorageKeys: item.audioStorageKey ? [item.audioStorageKey] : [],
    };
  }

  async listShareLinks(lectureId: string): Promise<ShareLinkDto[]> {
    return [...this.shareLinks.values()]
      .filter((entry) => entry.dto.lectureId === lectureId)
      .sort((a, b) => b.dto.createdAt.localeCompare(a.dto.createdAt))
      .map((entry) => ({ ...entry.dto }));
  }

  async findShareLinkById(lectureId: string, shareLinkId: string): Promise<ShareLinkDto | null> {
    const entry = this.shareLinks.get(shareLinkId);
    if (!entry || entry.dto.lectureId !== lectureId) return null;
    return { ...entry.dto };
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
    const creator = await this.authStore.findUserById(input.createdByUserId);
    const dto: ShareLinkDto = {
      id: input.id,
      lectureId: input.lectureId,
      label: input.label,
      tokenPrefix: input.tokenPrefix,
      createdByUserId: input.createdByUserId,
      createdByName: creator?.displayName ?? "Unknown",
      createdAt: new Date().toISOString(),
      revokedAt: null,
      expiresAt: input.expiresAt ? input.expiresAt.toISOString() : null,
      lastAccessedAt: null,
      accessCount: 0,
    };
    this.shareLinks.set(dto.id, { dto, tokenHash: input.tokenHash });
    return { ...dto };
  }

  async revokeShareLink(input: {
    shareLinkId: string;
    revokedById: string;
    revokedAt: Date;
  }): Promise<ShareLinkDto> {
    const entry = this.shareLinks.get(input.shareLinkId)!;
    const updated: ShareLinkDto = {
      ...entry.dto,
      revokedAt: input.revokedAt.toISOString(),
    };
    this.shareLinks.set(input.shareLinkId, { ...entry, dto: updated });
    return { ...updated };
  }

  async findPublicSharedLectureByTokenHash(
    tokenHash: string,
  ): Promise<StoredPublicSharedLectureRecord | null> {
    const found = [...this.shareLinks.values()].find((entry) => entry.tokenHash === tokenHash);
    if (!found) return null;
    const item = this.lecturesStore.lectures.get(found.dto.lectureId);
    if (!item) return null;

    const [transcript, notes] = await Promise.all([
      this.transcriptStore.findTranscriptDetail(
        item.summary.id,
        item.activeTranscriptVersionId ?? undefined,
      ),
      this.notesStore.findNotesDetail(item.summary.id, item.activeNotesVersionId ?? undefined),
    ]);

    return {
      shareLinkId: found.dto.id,
      revokedAt: found.dto.revokedAt ? new Date(found.dto.revokedAt) : null,
      expiresAt: found.dto.expiresAt ? new Date(found.dto.expiresAt) : null,
      lecture: {
        ...item.summary,
        deletedAt: item.deletedAt,
        activeTranscriptVersionId: item.activeTranscriptVersionId,
        activeNotesVersionId: item.activeNotesVersionId,
      },
      transcript,
      notes,
    };
  }

  async recordShareLinkAccess(shareLinkId: string, accessedAt: Date): Promise<void> {
    const entry = this.shareLinks.get(shareLinkId);
    if (!entry) return;
    entry.dto = {
      ...entry.dto,
      lastAccessedAt: accessedAt.toISOString(),
      accessCount: entry.dto.accessCount + 1,
    };
  }

  async trashLecture(input: {
    lectureId: string;
    deletedById: string;
    deletedAt: Date;
    purgeAfter: Date;
    preTrashPublicationStatus: LecturePublicationStatus;
  }): Promise<void> {
    const item = this.lecturesStore.lectures.get(input.lectureId)!;
    this.preTrashByLectureId.set(input.lectureId, input.preTrashPublicationStatus);
    item.summary = {
      ...item.summary,
      publicationStatus: "TRASHED",
      updatedAt: new Date().toISOString(),
    };
    item.deletedAt = input.deletedAt;
    item.purgeAfter = input.purgeAfter;
  }

  async listTrashedLectures(filter: {
    ownerTeacherId?: string;
  }): Promise<StoredTrashedLectureRecord[]> {
    const rows: StoredTrashedLectureRecord[] = [];
    for (const item of this.lecturesStore.lectures.values()) {
      if (item.summary.publicationStatus !== "TRASHED" || !item.deletedAt) continue;
      if (filter.ownerTeacherId && item.summary.ownerTeacherId !== filter.ownerTeacherId) {
        continue;
      }
      rows.push({
        summary: { ...item.summary },
        deletedAt: item.deletedAt,
        purgeAfter: item.purgeAfter ?? item.deletedAt,
        preTrashPublicationStatus: this.preTrashByLectureId.get(item.summary.id) ?? null,
      });
    }
    return rows;
  }

  async restoreLecture(input: {
    lectureId: string;
    restoredStatus: Exclude<LecturePublicationStatus, "TRASHED">;
  }): Promise<LectureSummaryDto> {
    const item = this.lecturesStore.lectures.get(input.lectureId)!;
    this.preTrashByLectureId.delete(input.lectureId);
    item.summary = {
      ...item.summary,
      publicationStatus: input.restoredStatus,
      updatedAt: new Date().toISOString(),
    };
    item.deletedAt = null;
    item.purgeAfter = null;
    return { ...item.summary };
  }

  async permanentlyDeleteLecture(lectureId: string): Promise<void> {
    this.lecturesStore.lectures.delete(lectureId);
    this.preTrashByLectureId.delete(lectureId);
    for (const [linkId, entry] of this.shareLinks.entries()) {
      if (entry.dto.lectureId === lectureId) {
        this.shareLinks.delete(linkId);
      }
    }
  }
}
