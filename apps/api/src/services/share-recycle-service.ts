import crypto from "node:crypto";
import type {
  CreateShareLinkRequest,
  CreateShareLinkResponseDto,
  LecturePublicationStatus,
  LectureSummaryDto,
  NotesDetailDto,
  PublicSharedLectureDto,
  RecycleBinItemDto,
  ShareLinkDto,
  TranscriptDetailDto,
} from "@slate/contracts";
import {
  canAccessAdminArea,
  canManageShareLinks,
  canPurgeLecture,
  canRestoreLecture,
  canTrashLecture,
  computePurgeAfterDate,
  isActorOperational,
  resolveRestoredPublicationStatus,
  type LecturePolicyTarget,
} from "@slate/domain";
import type { StorageAdapter } from "@slate/storage";
import { AppError } from "../lib/errors.js";
import type { AuthenticatedUser } from "../types/express.d.ts";
import type { AuditService } from "./audit-service.js";
import type { RequestClientMeta } from "./auth-service.js";

export interface StoredLectureLifecycleTarget extends LecturePolicyTarget {
  preTrashPublicationStatus: LecturePublicationStatus | null;
  assetStorageKeys: string[];
}

export interface StoredShareLinkRecord {
  dto: ShareLinkDto;
}

export interface StoredPublicSharedLectureRecord {
  shareLinkId: string;
  revokedAt: Date | null;
  expiresAt: Date | null;
  lecture: LectureSummaryDto & {
    deletedAt: Date | null;
    activeTranscriptVersionId: string | null;
    activeNotesVersionId: string | null;
  };
  transcript: TranscriptDetailDto | null;
  notes: NotesDetailDto | null;
}

export interface StoredTrashedLectureRecord {
  summary: LectureSummaryDto;
  deletedAt: Date;
  purgeAfter: Date;
  preTrashPublicationStatus: LecturePublicationStatus | null;
}

export interface ShareRecycleStore {
  findLectureTarget(lectureId: string): Promise<StoredLectureLifecycleTarget | null>;
  listShareLinks(lectureId: string): Promise<ShareLinkDto[]>;
  findShareLinkById(lectureId: string, shareLinkId: string): Promise<ShareLinkDto | null>;
  createShareLink(input: {
    id: string;
    lectureId: string;
    tokenHash: string;
    tokenPrefix: string;
    label: string | null;
    createdByUserId: string;
    expiresAt: Date | null;
  }): Promise<ShareLinkDto>;
  revokeShareLink(input: {
    shareLinkId: string;
    revokedById: string;
    revokedAt: Date;
  }): Promise<ShareLinkDto>;
  findPublicSharedLectureByTokenHash(
    tokenHash: string,
  ): Promise<StoredPublicSharedLectureRecord | null>;
  recordShareLinkAccess(shareLinkId: string, accessedAt: Date): Promise<void>;
  trashLecture(input: {
    lectureId: string;
    deletedById: string;
    deletedAt: Date;
    purgeAfter: Date;
    preTrashPublicationStatus: LecturePublicationStatus;
  }): Promise<void>;
  listTrashedLectures(filter: { ownerTeacherId?: string }): Promise<StoredTrashedLectureRecord[]>;
  restoreLecture(input: {
    lectureId: string;
    restoredStatus: Exclude<LecturePublicationStatus, "TRASHED">;
  }): Promise<LectureSummaryDto>;
  permanentlyDeleteLecture(lectureId: string): Promise<void>;
}

export function hashShareToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function generateOpaqueShareToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

function assertShareOrTrashOwnership(
  actor: AuthenticatedUser,
  target: LecturePolicyTarget,
  deniedMessage: string,
): void {
  if (!isActorOperational(actor) || actor.role === "STUDENT") {
    throw new AppError({
      statusCode: 403,
      code: "FORBIDDEN",
      message: deniedMessage,
    });
  }
  if (actor.role === "TEACHER" && target.ownerTeacherId !== actor.id) {
    throw new AppError({
      statusCode: 403,
      code: "FORBIDDEN",
      message: deniedMessage,
    });
  }
}

export class ShareRecycleService {
  constructor(
    private readonly store: ShareRecycleStore,
    private readonly storage: StorageAdapter,
    private readonly auditService: AuditService,
    private readonly config: {
      appOrigin: string;
      trashRetentionDays: number;
    },
  ) {}

  private async requireLectureTarget(lectureId: string): Promise<StoredLectureLifecycleTarget> {
    const target = await this.store.findLectureTarget(lectureId);
    if (!target) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Lecture not found.",
      });
    }
    return target;
  }

  async listShareLinks(actor: AuthenticatedUser, lectureId: string): Promise<ShareLinkDto[]> {
    const target = await this.requireLectureTarget(lectureId);
    if (!canManageShareLinks(actor, target, "LIST")) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "You do not have permission to manage share links for this lecture.",
      });
    }
    return this.store.listShareLinks(lectureId);
  }

  async createShareLink(
    actor: AuthenticatedUser,
    lectureId: string,
    payload: CreateShareLinkRequest,
    meta: RequestClientMeta,
  ): Promise<CreateShareLinkResponseDto> {
    const target = await this.requireLectureTarget(lectureId);
    assertShareOrTrashOwnership(
      actor,
      target,
      "Only the owning teacher or an administrator can create share links for this lecture.",
    );

    if (!canManageShareLinks(actor, target, "CREATE")) {
      throw new AppError({
        statusCode: 409,
        code: "CONFLICT",
        message: "Share links can only be created for currently published lectures.",
      });
    }

    let expiresAtDate: Date | null = null;
    if (payload.expiresAt) {
      expiresAtDate = new Date(payload.expiresAt);
      if (Number.isNaN(expiresAtDate.getTime()) || expiresAtDate.getTime() <= Date.now()) {
        throw new AppError({
          statusCode: 422,
          code: "VALIDATION_ERROR",
          message: "Share link expiry must be a valid future timestamp.",
          fields: { expiresAt: "Expiry timestamp must be in the future." },
        });
      }
    }

    const token = generateOpaqueShareToken();
    const tokenHash = hashShareToken(token);
    const tokenPrefix = token.slice(0, 8);
    const label = payload.label?.trim() ? payload.label.trim() : null;

    const shareLink = await this.store.createShareLink({
      id: crypto.randomUUID(),
      lectureId,
      tokenHash,
      tokenPrefix,
      label,
      createdByUserId: actor.id,
      expiresAt: expiresAtDate,
    });

    await this.auditService.record({
      actorUserId: actor.id,
      action: "SHARE_LINK_CREATED",
      resourceType: "share_link",
      resourceId: shareLink.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        lectureId,
        tokenPrefix,
        hasLabel: Boolean(label),
        expiresAt: shareLink.expiresAt,
      },
    });

    const origin = this.config.appOrigin.replace(/\/+$/, "");
    return {
      shareLink,
      token,
      shareUrl: `${origin}/shared/${token}`,
    };
  }

  async revokeShareLink(
    actor: AuthenticatedUser,
    lectureId: string,
    shareLinkId: string,
    meta: RequestClientMeta,
  ): Promise<void> {
    const target = await this.requireLectureTarget(lectureId);
    if (!canManageShareLinks(actor, target, "REVOKE")) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Only the owning teacher or an administrator can revoke this share link.",
      });
    }

    const existing = await this.store.findShareLinkById(lectureId, shareLinkId);
    if (!existing) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Share link not found.",
      });
    }

    if (!existing.revokedAt) {
      await this.store.revokeShareLink({
        shareLinkId,
        revokedById: actor.id,
        revokedAt: new Date(),
      });
    }

    await this.auditService.record({
      actorUserId: actor.id,
      action: "SHARE_LINK_REVOKED",
      resourceType: "share_link",
      resourceId: shareLinkId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        lectureId,
        tokenPrefix: existing.tokenPrefix,
      },
    });
  }

  async resolvePublicSharedLecture(rawToken: string): Promise<PublicSharedLectureDto> {
    const normalizedToken = rawToken.trim();
    if (normalizedToken.length < 16 || normalizedToken.length > 256) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Shared lecture link is invalid, revoked, or no longer available.",
      });
    }

    const tokenHash = hashShareToken(normalizedToken);
    const record = await this.store.findPublicSharedLectureByTokenHash(tokenHash);
    const nowMs = Date.now();

    if (
      !record ||
      record.revokedAt !== null ||
      (record.expiresAt !== null && record.expiresAt.getTime() <= nowMs) ||
      record.lecture.deletedAt !== null ||
      record.lecture.publicationStatus !== "PUBLISHED"
    ) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Shared lecture link is invalid, revoked, or no longer available.",
      });
    }

    await this.store.recordShareLinkAccess(record.shareLinkId, new Date(nowMs));

    return {
      lecture: {
        id: record.lecture.id,
        title: record.lecture.title,
        description: record.lecture.description,
        languageHint: record.lecture.languageHint,
        lectureDate: record.lecture.lectureDate,
        courseCode: record.lecture.courseCode,
        courseTitle: record.lecture.courseTitle,
        semesterCode: record.lecture.semesterCode,
        semesterName: record.lecture.semesterName,
        subjectCode: record.lecture.subjectCode,
        subjectTitle: record.lecture.subjectTitle,
        ownerTeacherName: record.lecture.ownerTeacherName,
        publishedAt: record.lecture.publishedAt ?? null,
        durationMs: record.lecture.durationMs,
      },
      transcript: record.transcript,
      notes: record.notes,
    };
  }

  async trashLecture(
    actor: AuthenticatedUser,
    lectureId: string,
    meta: RequestClientMeta,
  ): Promise<void> {
    const target = await this.requireLectureTarget(lectureId);
    assertShareOrTrashOwnership(
      actor,
      target,
      "Only the owning teacher or an administrator can move this lecture to the recycle bin.",
    );

    if (!canTrashLecture(actor, target)) {
      throw new AppError({
        statusCode: 409,
        code: "CONFLICT",
        message: "This lecture is already in the recycle bin.",
      });
    }

    const now = new Date();
    const purgeAfter = computePurgeAfterDate(now, this.config.trashRetentionDays);

    await this.store.trashLecture({
      lectureId,
      deletedById: actor.id,
      deletedAt: now,
      purgeAfter,
      preTrashPublicationStatus: target.publicationStatus,
    });

    await this.auditService.record({
      actorUserId: actor.id,
      action: "LECTURE_TRASHED",
      resourceType: "lecture",
      resourceId: lectureId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        previousPublicationStatus: target.publicationStatus,
        purgeAfter: purgeAfter.toISOString(),
      },
    });
  }

  async listTrashedLectures(actor: AuthenticatedUser): Promise<RecycleBinItemDto[]> {
    if (!isActorOperational(actor) || actor.role === "STUDENT") {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Only teachers and administrators can access the recycle bin.",
      });
    }

    const rows = await this.store.listTrashedLectures(
      actor.role === "ADMIN" ? {} : { ownerTeacherId: actor.id },
    );

    return rows.map((row) => ({
      ...row.summary,
      deletedAt: row.deletedAt.toISOString(),
      purgeAfter: row.purgeAfter.toISOString(),
      preTrashPublicationStatus: row.preTrashPublicationStatus,
      canRestore: canRestoreLecture(actor, {
        id: row.summary.id,
        ownerTeacherId: row.summary.ownerTeacherId,
        subjectId: row.summary.subjectId,
        courseId: row.summary.courseId,
        semesterId: row.summary.semesterId,
        processingStatus: row.summary.processingStatus,
        publicationStatus: row.summary.publicationStatus,
        deletedAt: row.deletedAt,
        purgeAfter: row.purgeAfter,
      }),
    }));
  }

  async restoreLecture(
    actor: AuthenticatedUser,
    lectureId: string,
    meta: RequestClientMeta,
  ): Promise<LectureSummaryDto> {
    const target = await this.requireLectureTarget(lectureId);
    assertShareOrTrashOwnership(
      actor,
      target,
      "Only the original teacher or an administrator can restore this lecture.",
    );

    if (!canRestoreLecture(actor, target)) {
      throw new AppError({
        statusCode: 409,
        code: "CONFLICT",
        message: "Only lectures in the recycle bin can be restored.",
      });
    }

    const restoredStatus = resolveRestoredPublicationStatus(target.preTrashPublicationStatus);
    const restored = await this.store.restoreLecture({
      lectureId,
      restoredStatus,
    });

    await this.auditService.record({
      actorUserId: actor.id,
      action: "LECTURE_RESTORED",
      resourceType: "lecture",
      resourceId: lectureId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        restoredPublicationStatus: restoredStatus,
      },
    });

    return restored;
  }

  async purgeExpiredLectureAdmin(
    actor: AuthenticatedUser,
    lectureId: string,
    meta: RequestClientMeta,
    now = new Date(),
  ): Promise<void> {
    if (!canAccessAdminArea(actor)) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Only administrators can trigger permanent lecture purge.",
      });
    }

    const target = await this.requireLectureTarget(lectureId);
    if (target.publicationStatus !== "TRASHED" || target.purgeAfter === null) {
      throw new AppError({
        statusCode: 409,
        code: "CONFLICT",
        message: "Only trashed lectures with a retention deadline can be purged.",
      });
    }

    if (!canPurgeLecture(actor, target, now)) {
      throw new AppError({
        statusCode: 409,
        code: "CONFLICT",
        message: "Lecture cannot be permanently purged before its retention period ends.",
      });
    }

    for (const key of target.assetStorageKeys) {
      await this.storage.deleteObject(key);
    }

    await this.store.permanentlyDeleteLecture(lectureId);

    await this.auditService.record({
      actorUserId: actor.id,
      action: "LECTURE_PERMANENTLY_PURGED",
      resourceType: "lecture",
      resourceId: lectureId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        deletedAssetCount: target.assetStorageKeys.length,
        purgeAfter: target.purgeAfter.toISOString(),
      },
    });
  }
}
