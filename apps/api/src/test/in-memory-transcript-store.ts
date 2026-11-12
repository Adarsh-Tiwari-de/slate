import crypto from "node:crypto";
import type {
  TranscriptDetailDto,
  TranscriptLanguageMode,
  TranscriptSegmentDto,
  TranscriptSource,
  TranscriptSpeakerDto,
  TranscriptVersionStatus,
  TranscriptVersionSummaryDto,
} from "@slate/contracts";
import { AppError } from "../lib/errors.js";
import type {
  CreateTranscriptVersionStoreInput,
  LectureTranscriptScopeRecord,
  TranscriptStore,
  UpdateTranscriptSegmentStoreInput,
  UpdateTranscriptSpeakerStoreInput,
} from "../services/transcript-service.js";
import type { InMemoryProcessingStore } from "./in-memory-test-doubles.js";

interface StoredTranscriptVersion {
  version: TranscriptVersionSummaryDto;
  speakers: TranscriptSpeakerDto[];
  segments: TranscriptSegmentDto[];
}

function deepCopyDetail(entry: StoredTranscriptVersion): TranscriptDetailDto {
  return {
    lectureId: entry.version.lectureId,
    version: { ...entry.version, languageDetected: [...entry.version.languageDetected] },
    speakers: entry.speakers.map((sp) => ({ ...sp })),
    segments: entry.segments.map((seg) => ({ ...seg })),
  };
}

export class InMemoryTranscriptStore implements TranscriptStore {
  private readonly versionsByLecture = new Map<string, StoredTranscriptVersion[]>();
  private readonly activeVersionIdByLecture = new Map<string, string>();

  constructor(private readonly processingStore: InMemoryProcessingStore) {}

  seedTranscript(input: {
    lectureId: string;
    source?: TranscriptSource;
    languageMode?: TranscriptLanguageMode;
    languageDetected?: string[];
    providerId?: string | null;
    modelId?: string | null;
    speakers: Array<{
      id?: string;
      providerLabel?: string | null;
      displayLabel: string;
      speakerKind: TranscriptSpeakerDto["speakerKind"];
      isPrimaryTeacher?: boolean;
      referenceMatchMethod?: string | null;
    }>;
    segments: Array<{
      id?: string;
      startMs: number;
      endMs: number;
      text: string;
      languageCode?: string | null;
      speakerIndex?: number | null;
      confidence?: number | null;
      isEdited?: boolean;
      overlapGroup?: string | null;
    }>;
  }): TranscriptDetailDto {
    const existing = this.versionsByLecture.get(input.lectureId) ?? [];
    for (const item of existing) {
      if (item.version.status === "CURRENT") {
        item.version.status = "SUPERSEDED";
      }
    }

    const versionId = crypto.randomUUID();
    const versionNumber =
      existing.reduce((max, entry) => Math.max(max, entry.version.versionNumber), 0) + 1;

    const speakers: TranscriptSpeakerDto[] = input.speakers.map((sp) => ({
      id: sp.id ?? crypto.randomUUID(),
      providerLabel: sp.providerLabel ?? null,
      displayLabel: sp.displayLabel,
      speakerKind: sp.speakerKind,
      isPrimaryTeacher: sp.isPrimaryTeacher ?? false,
      referenceMatchMethod: sp.referenceMatchMethod ?? null,
    }));

    const segments: TranscriptSegmentDto[] = input.segments.map((seg, index) => ({
      id: seg.id ?? crypto.randomUUID(),
      sequenceNumber: index,
      startMs: seg.startMs,
      endMs: seg.endMs,
      text: seg.text,
      languageCode: seg.languageCode ?? null,
      speakerId:
        seg.speakerIndex !== undefined && seg.speakerIndex !== null
          ? (speakers[seg.speakerIndex]?.id ?? null)
          : null,
      confidence: seg.confidence ?? null,
      isEdited: seg.isEdited ?? false,
      overlapGroup: seg.overlapGroup ?? null,
    }));

    const stored: StoredTranscriptVersion = {
      version: {
        id: versionId,
        lectureId: input.lectureId,
        versionNumber,
        source: input.source ?? "MACHINE",
        status: "CURRENT",
        languageDetected: input.languageDetected ?? ["en"],
        languageMode: input.languageMode ?? "ENGLISH",
        providerId: input.providerId ?? "mock-stt",
        modelId: input.modelId ?? "mock-model",
        processingRunId: null,
        createdByUserId: null,
        createdAt: new Date().toISOString(),
      },
      speakers,
      segments,
    };

    existing.push(stored);
    this.versionsByLecture.set(input.lectureId, existing);
    this.activeVersionIdByLecture.set(input.lectureId, versionId);
    return deepCopyDetail(stored);
  }

  async findLectureScopeForActor(
    lectureId: string,
    actorUserId: string,
  ): Promise<LectureTranscriptScopeRecord | null> {
    const scope = await this.processingStore.findLectureScopeForActor(lectureId, actorUserId);
    if (!scope) {
      return null;
    }
    return {
      id: scope.id,
      ownerTeacherId: scope.ownerTeacherId,
      subjectId: scope.subjectId,
      courseId: scope.courseId,
      semesterId: scope.semesterId,
      processingStatus: scope.processingStatus,
      publicationStatus: scope.publicationStatus,
      deletedAt: scope.deletedAt,
      purgeAfter: scope.purgeAfter,
      activeTranscriptVersionId: this.activeVersionIdByLecture.get(lectureId) ?? null,
      isTeacherAssigned: scope.isTeacherAssigned,
      isStudentEnrolled: scope.isStudentEnrolled,
    };
  }

  async findTranscriptDetail(
    lectureId: string,
    versionId?: string,
  ): Promise<TranscriptDetailDto | null> {
    const versions = this.versionsByLecture.get(lectureId) ?? [];
    const target = versionId
      ? versions.find((entry) => entry.version.id === versionId)
      : [...versions].reverse().find((entry) => entry.version.status === "CURRENT");
    return target ? deepCopyDetail(target) : null;
  }

  async listTranscriptVersions(lectureId: string): Promise<TranscriptVersionSummaryDto[]> {
    const versions = this.versionsByLecture.get(lectureId) ?? [];
    return [...versions]
      .sort((a, b) => b.version.versionNumber - a.version.versionNumber)
      .map((entry) => ({
        ...entry.version,
        languageDetected: [...entry.version.languageDetected],
      }));
  }

  private nextVersionNumber(versions: StoredTranscriptVersion[]): number {
    return versions.reduce((max, entry) => Math.max(max, entry.version.versionNumber), 0) + 1;
  }

  async createVersionFromBase(input: CreateTranscriptVersionStoreInput): Promise<{
    detail: TranscriptDetailDto;
    editedSegmentCount: number;
  }> {
    const versions = this.versionsByLecture.get(input.lectureId) ?? [];
    const base = versions.find((entry) => entry.version.id === input.request.baseVersionId);
    if (!base) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Base transcript version not found.",
      });
    }

    const activeId = this.activeVersionIdByLecture.get(input.lectureId) ?? null;
    if (
      input.request.makeCurrent &&
      (base.version.status !== "CURRENT" || activeId !== base.version.id)
    ) {
      throw new AppError({
        statusCode: 409,
        code: "VERSION_CONFLICT",
        message:
          "The transcript has changed since you loaded it. Reload the latest version before saving.",
      });
    }

    const nextStatus: TranscriptVersionStatus = input.request.makeCurrent ? "CURRENT" : "DRAFT";
    if (input.request.makeCurrent) {
      for (const entry of versions) {
        if (entry.version.status === "CURRENT") {
          entry.version.status = "SUPERSEDED";
        }
      }
    }

    const speakerMap = new Map<string, string>();
    const clonedSpeakers: TranscriptSpeakerDto[] = base.speakers.map((sp) => {
      const nextId = crypto.randomUUID();
      speakerMap.set(sp.id, nextId);
      return { ...sp, id: nextId };
    });

    const baseSegById = new Map(base.segments.map((seg) => [seg.id, seg]));
    let editedSegmentCount = 0;
    const clonedSegments: TranscriptSegmentDto[] = input.request.segments
      ? input.request.segments.map((incoming, i) => {
          if (incoming.speakerId !== null && !speakerMap.has(incoming.speakerId)) {
            throw new AppError({
              statusCode: 400,
              code: "VALIDATION_ERROR",
              message: "Transcript segment references an unknown speaker for this version.",
            });
          }
          const baseSeg = incoming.segmentId ? baseSegById.get(incoming.segmentId) : undefined;
          if (incoming.segmentId && !baseSeg) {
            throw new AppError({
              statusCode: 400,
              code: "VALIDATION_ERROR",
              message: "Transcript segment does not belong to the selected base version.",
            });
          }
          const nextLang =
            incoming.languageCode !== undefined
              ? incoming.languageCode
              : (baseSeg?.languageCode ?? null);
          const changed =
            !baseSeg ||
            incoming.text !== baseSeg.text ||
            incoming.speakerId !== baseSeg.speakerId ||
            incoming.startMs !== baseSeg.startMs ||
            incoming.endMs !== baseSeg.endMs ||
            nextLang !== baseSeg.languageCode;
          if (changed) {
            editedSegmentCount++;
          }
          return {
            id: crypto.randomUUID(),
            sequenceNumber: i,
            startMs: incoming.startMs,
            endMs: incoming.endMs,
            text: incoming.text,
            languageCode: nextLang,
            speakerId: incoming.speakerId ? (speakerMap.get(incoming.speakerId) ?? null) : null,
            confidence: baseSeg?.confidence ?? null,
            isEdited: (baseSeg?.isEdited ?? false) || changed,
            overlapGroup: baseSeg?.overlapGroup ?? null,
          };
        })
      : base.segments.map((seg, i) => ({
          ...seg,
          id: crypto.randomUUID(),
          sequenceNumber: i,
          speakerId: seg.speakerId ? (speakerMap.get(seg.speakerId) ?? null) : null,
        }));

    const newVersion: StoredTranscriptVersion = {
      version: {
        id: crypto.randomUUID(),
        lectureId: input.lectureId,
        versionNumber: this.nextVersionNumber(versions),
        source: "TEACHER_EDIT",
        status: nextStatus,
        languageDetected: [...base.version.languageDetected],
        languageMode: base.version.languageMode,
        providerId: base.version.providerId,
        modelId: base.version.modelId,
        processingRunId: null,
        createdByUserId: input.actorUserId,
        createdAt: new Date().toISOString(),
      },
      speakers: clonedSpeakers,
      segments: clonedSegments,
    };

    versions.push(newVersion);
    this.versionsByLecture.set(input.lectureId, versions);
    if (input.request.makeCurrent) {
      this.activeVersionIdByLecture.set(input.lectureId, newVersion.version.id);
    }

    return { detail: deepCopyDetail(newVersion), editedSegmentCount };
  }

  async updateSegmentAsNewVersion(
    input: UpdateTranscriptSegmentStoreInput,
  ): Promise<{ detail: TranscriptDetailDto; fromVersionNumber: number }> {
    const versions = this.versionsByLecture.get(input.lectureId) ?? [];
    const current = [...versions].reverse().find((entry) => entry.version.status === "CURRENT");
    if (!current) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "No active transcript exists for this lecture.",
      });
    }
    if (current.version.versionNumber !== input.request.ifMatchVersion) {
      throw new AppError({
        statusCode: 409,
        code: "VERSION_CONFLICT",
        message: "The transcript has changed since you loaded it.",
      });
    }
    const targetSeg = current.segments.find((s) => s.id === input.segmentId);
    if (!targetSeg) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Transcript segment not found in current version.",
      });
    }

    const nextStart = input.request.startMs ?? targetSeg.startMs;
    const nextEnd = input.request.endMs ?? targetSeg.endMs;
    if (nextEnd < nextStart) {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Segment end timestamp cannot be earlier than start timestamp.",
      });
    }
    if (
      input.request.speakerId !== undefined &&
      input.request.speakerId !== null &&
      !current.speakers.some((sp) => sp.id === input.request.speakerId)
    ) {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Selected speaker does not exist in this transcript version.",
      });
    }

    const fromVersionNumber = current.version.versionNumber;
    current.version.status = "SUPERSEDED";

    const speakerMap = new Map<string, string>();
    const clonedSpeakers = current.speakers.map((sp) => {
      const nextId = crypto.randomUUID();
      speakerMap.set(sp.id, nextId);
      return { ...sp, id: nextId };
    });

    const clonedSegments = current.segments.map((seg, i) => {
      const isTarget = seg.id === input.segmentId;
      const oldSpeakerId = isTarget
        ? input.request.speakerId !== undefined
          ? input.request.speakerId
          : seg.speakerId
        : seg.speakerId;
      return {
        id: crypto.randomUUID(),
        sequenceNumber: i,
        startMs: isTarget ? nextStart : seg.startMs,
        endMs: isTarget ? nextEnd : seg.endMs,
        text: isTarget ? (input.request.text ?? seg.text) : seg.text,
        languageCode: isTarget
          ? input.request.languageCode !== undefined
            ? input.request.languageCode
            : seg.languageCode
          : seg.languageCode,
        speakerId: oldSpeakerId ? (speakerMap.get(oldSpeakerId) ?? null) : null,
        confidence: seg.confidence,
        isEdited: isTarget ? true : seg.isEdited,
        overlapGroup: seg.overlapGroup,
      };
    });

    const newVersion: StoredTranscriptVersion = {
      version: {
        ...current.version,
        id: crypto.randomUUID(),
        versionNumber: this.nextVersionNumber(versions),
        source: "TEACHER_EDIT",
        status: "CURRENT",
        languageDetected: [...current.version.languageDetected],
        processingRunId: null,
        createdByUserId: input.actorUserId,
        createdAt: new Date().toISOString(),
      },
      speakers: clonedSpeakers,
      segments: clonedSegments,
    };

    versions.push(newVersion);
    this.activeVersionIdByLecture.set(input.lectureId, newVersion.version.id);
    return { detail: deepCopyDetail(newVersion), fromVersionNumber };
  }

  async updateSpeakerAsNewVersion(
    input: UpdateTranscriptSpeakerStoreInput,
  ): Promise<{ detail: TranscriptDetailDto; fromVersionNumber: number }> {
    const versions = this.versionsByLecture.get(input.lectureId) ?? [];
    const current = [...versions].reverse().find((entry) => entry.version.status === "CURRENT");
    if (!current) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "No active transcript exists for this lecture.",
      });
    }
    if (current.version.versionNumber !== input.request.ifMatchVersion) {
      throw new AppError({
        statusCode: 409,
        code: "VERSION_CONFLICT",
        message: "The transcript has changed since you loaded it.",
      });
    }
    if (!current.speakers.some((sp) => sp.id === input.speakerId)) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Transcript speaker not found in current version.",
      });
    }

    const fromVersionNumber = current.version.versionNumber;
    current.version.status = "SUPERSEDED";

    const speakerMap = new Map<string, string>();
    const clonedSpeakers = current.speakers.map((sp) => {
      const nextId = crypto.randomUUID();
      speakerMap.set(sp.id, nextId);
      const isTarget = sp.id === input.speakerId;
      let nextPrimary = sp.isPrimaryTeacher;
      if (input.request.isPrimaryTeacher === true) {
        nextPrimary = isTarget;
      } else if (isTarget && input.request.isPrimaryTeacher === false) {
        nextPrimary = false;
      }
      return {
        ...sp,
        id: nextId,
        displayLabel: isTarget ? (input.request.displayLabel ?? sp.displayLabel) : sp.displayLabel,
        speakerKind: isTarget ? (input.request.speakerKind ?? sp.speakerKind) : sp.speakerKind,
        isPrimaryTeacher: nextPrimary,
      };
    });

    const clonedSegments = current.segments.map((seg, i) => ({
      ...seg,
      id: crypto.randomUUID(),
      sequenceNumber: i,
      speakerId: seg.speakerId ? (speakerMap.get(seg.speakerId) ?? null) : null,
    }));

    const newVersion: StoredTranscriptVersion = {
      version: {
        ...current.version,
        id: crypto.randomUUID(),
        versionNumber: this.nextVersionNumber(versions),
        source: "TEACHER_EDIT",
        status: "CURRENT",
        languageDetected: [...current.version.languageDetected],
        processingRunId: null,
        createdByUserId: input.actorUserId,
        createdAt: new Date().toISOString(),
      },
      speakers: clonedSpeakers,
      segments: clonedSegments,
    };

    versions.push(newVersion);
    this.activeVersionIdByLecture.set(input.lectureId, newVersion.version.id);
    return { detail: deepCopyDetail(newVersion), fromVersionNumber };
  }
}
