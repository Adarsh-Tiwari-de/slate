import crypto from "node:crypto";
import {
  renderStructuredNotesToMarkdown,
  type CreateNotesVersionRequest,
  type NotesDetailDto,
  type NotesSource,
  type NotesVersionSummaryDto,
  type StructuredNotesContent,
  type TranscriptLanguageMode,
  type UpdateNotesRequest,
} from "@slate/contracts";
import { AppError } from "../lib/errors.js";
import type { LectureNotesScopeRecord, NotesStore } from "../services/notes-service.js";
import type { InMemoryProcessingStore } from "./in-memory-test-doubles.js";
import type { InMemoryTranscriptStore } from "./in-memory-transcript-store.js";

interface StoredNotesVersion {
  version: NotesVersionSummaryDto;
  content: StructuredNotesContent;
  renderedMarkdown: string;
}

function cloneDetail(entry: StoredNotesVersion): NotesDetailDto {
  return {
    lectureId: entry.version.lectureId,
    version: { ...entry.version },
    content: structuredClone(entry.content),
    renderedMarkdown: entry.renderedMarkdown,
  };
}

export class InMemoryNotesStore implements NotesStore {
  private readonly versionsByLecture = new Map<string, StoredNotesVersion[]>();
  private readonly activeVersionIdByLecture = new Map<string, string>();

  constructor(
    private readonly processingStore: InMemoryProcessingStore,
    private readonly transcriptStore?: InMemoryTranscriptStore,
  ) {}

  seedNotes(input: {
    lectureId: string;
    transcriptVersionId: string;
    transcriptVersionNumber?: number;
    source?: NotesSource;
    languageMode?: TranscriptLanguageMode;
    providerId?: string | null;
    modelId?: string | null;
    content: StructuredNotesContent;
  }): NotesDetailDto {
    const versions = this.versionsByLecture.get(input.lectureId) ?? [];
    for (const v of versions) {
      if (v.version.status === "CURRENT") {
        v.version.status = "SUPERSEDED";
      }
    }

    const versionId = crypto.randomUUID();
    const versionNumber = versions.reduce((m, v) => Math.max(m, v.version.versionNumber), 0) + 1;

    const entry: StoredNotesVersion = {
      version: {
        id: versionId,
        lectureId: input.lectureId,
        transcriptVersionId: input.transcriptVersionId,
        transcriptVersionNumber: input.transcriptVersionNumber ?? 1,
        versionNumber,
        source: input.source ?? "MACHINE",
        status: "CURRENT",
        languageMode: input.languageMode ?? "ENGLISH",
        schemaVersion: input.content.schemaVersion,
        providerId: input.providerId ?? "mock-notes",
        modelId: input.modelId ?? "mock-grounded-notes-v1",
        processingRunId: null,
        createdByUserId: null,
        createdAt: new Date().toISOString(),
      },
      content: structuredClone(input.content),
      renderedMarkdown: renderStructuredNotesToMarkdown(input.content),
    };

    versions.push(entry);
    this.versionsByLecture.set(input.lectureId, versions);
    this.activeVersionIdByLecture.set(input.lectureId, versionId);
    return cloneDetail(entry);
  }

  async findLectureScopeForActor(
    lectureId: string,
    actorUserId: string,
  ): Promise<LectureNotesScopeRecord | null> {
    const scope = await this.processingStore.findLectureScopeForActor(lectureId, actorUserId);
    if (!scope) {
      return null;
    }
    const currentTranscript = this.transcriptStore
      ? await this.transcriptStore.findTranscriptDetail(lectureId)
      : null;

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
      activeNotesVersionId: this.activeVersionIdByLecture.get(lectureId) ?? null,
      activeTranscriptVersionId: currentTranscript?.version.id ?? null,
      isTeacherAssigned: scope.isTeacherAssigned,
      isStudentEnrolled: scope.isStudentEnrolled,
    };
  }

  async findNotesDetail(lectureId: string, versionId?: string): Promise<NotesDetailDto | null> {
    const versions = this.versionsByLecture.get(lectureId) ?? [];
    const target = versionId
      ? versions.find((v) => v.version.id === versionId)
      : [...versions].reverse().find((v) => v.version.status === "CURRENT");
    return target ? cloneDetail(target) : null;
  }

  async listNotesVersions(lectureId: string): Promise<NotesVersionSummaryDto[]> {
    const versions = this.versionsByLecture.get(lectureId) ?? [];
    return [...versions]
      .sort((a, b) => b.version.versionNumber - a.version.versionNumber)
      .map((v) => ({ ...v.version }));
  }

  async findTargetTranscriptVersionId(
    lectureId: string,
    requestedVersionId?: string,
  ): Promise<{ id: string; versionNumber: number } | null> {
    if (!this.transcriptStore) {
      return null;
    }
    const detail = await this.transcriptStore.findTranscriptDetail(lectureId, requestedVersionId);
    if (!detail) {
      return null;
    }
    return { id: detail.version.id, versionNumber: detail.version.versionNumber };
  }

  async createVersionFromBase(input: {
    lectureId: string;
    actorUserId: string;
    request: CreateNotesVersionRequest;
    renderedMarkdown: string;
  }): Promise<NotesDetailDto> {
    const versions = this.versionsByLecture.get(input.lectureId) ?? [];
    const base = versions.find((v) => v.version.id === input.request.baseVersionId);
    if (!base) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Base notes version not found.",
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
          "Notes have changed since you loaded them. Reload the latest version before saving.",
      });
    }

    if (input.request.makeCurrent) {
      for (const v of versions) {
        if (v.version.status === "CURRENT") {
          v.version.status = "SUPERSEDED";
        }
      }
    }

    const nextVersionNumber =
      versions.reduce((m, v) => Math.max(m, v.version.versionNumber), 0) + 1;
    const entry: StoredNotesVersion = {
      version: {
        ...base.version,
        id: crypto.randomUUID(),
        versionNumber: nextVersionNumber,
        source: "TEACHER_EDIT",
        status: input.request.makeCurrent ? "CURRENT" : "DRAFT",
        processingRunId: null,
        createdByUserId: input.actorUserId,
        createdAt: new Date().toISOString(),
      },
      content: structuredClone(input.request.content),
      renderedMarkdown: input.renderedMarkdown,
    };

    versions.push(entry);
    this.versionsByLecture.set(input.lectureId, versions);
    if (input.request.makeCurrent) {
      this.activeVersionIdByLecture.set(input.lectureId, entry.version.id);
    }
    return cloneDetail(entry);
  }

  async updateCurrentAsNewVersion(input: {
    lectureId: string;
    actorUserId: string;
    request: UpdateNotesRequest;
    renderedMarkdown: string;
  }): Promise<{ detail: NotesDetailDto; fromVersionNumber: number }> {
    const versions = this.versionsByLecture.get(input.lectureId) ?? [];
    const current = [...versions].reverse().find((v) => v.version.status === "CURRENT");
    if (!current) {
      throw new AppError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "No active notes exist for this lecture.",
      });
    }
    if (current.version.versionNumber !== input.request.ifMatchVersion) {
      throw new AppError({
        statusCode: 409,
        code: "VERSION_CONFLICT",
        message:
          "Notes have changed since you loaded them. Reload the latest version before saving.",
      });
    }

    const fromVersionNumber = current.version.versionNumber;
    current.version.status = "SUPERSEDED";

    const nextVersionNumber =
      versions.reduce((m, v) => Math.max(m, v.version.versionNumber), 0) + 1;
    const entry: StoredNotesVersion = {
      version: {
        ...current.version,
        id: crypto.randomUUID(),
        versionNumber: nextVersionNumber,
        source: "TEACHER_EDIT",
        status: "CURRENT",
        processingRunId: null,
        createdByUserId: input.actorUserId,
        createdAt: new Date().toISOString(),
      },
      content: structuredClone(input.request.content),
      renderedMarkdown: input.renderedMarkdown,
    };
    versions.push(entry);
    this.activeVersionIdByLecture.set(input.lectureId, entry.version.id);
    return { detail: cloneDetail(entry), fromVersionNumber };
  }
}
