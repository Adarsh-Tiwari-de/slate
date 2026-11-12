import {
  StructuredNotesContentSchema,
  type CreateNotesVersionRequest,
  type LectureProcessingStatus,
  type LecturePublicationStatus,
  type NotesDetailDto,
  type NotesSource,
  type NotesVersionStatus,
  type NotesVersionSummaryDto,
  type TranscriptLanguageMode,
  type UpdateNotesRequest,
} from "@slate/contracts";
import { Prisma, type NotesVersion, type PrismaClient } from "@slate/database";
import { AppError } from "../lib/errors.js";
import type { LectureNotesScopeRecord, NotesStore } from "../services/notes-service.js";

type NotesWithTranscript = NotesVersion & {
  transcriptVersion: { versionNumber: number };
};

function toSummaryDto(row: NotesWithTranscript): NotesVersionSummaryDto {
  return {
    id: row.id,
    lectureId: row.lectureId,
    transcriptVersionId: row.transcriptVersionId,
    transcriptVersionNumber: row.transcriptVersion.versionNumber,
    versionNumber: row.versionNumber,
    source: row.source as NotesSource,
    status: row.status as NotesVersionStatus,
    languageMode: row.languageMode as TranscriptLanguageMode,
    schemaVersion: row.schemaVersion,
    providerId: row.providerId,
    modelId: row.modelId,
    processingRunId: row.processingRunId,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt.toISOString(),
  };
}

function toDetailDto(row: NotesWithTranscript): NotesDetailDto {
  const content = StructuredNotesContentSchema.parse(row.contentJson);
  return {
    lectureId: row.lectureId,
    version: toSummaryDto(row),
    content,
    renderedMarkdown: row.renderedMarkdown,
  };
}

function mapTransactionConflict(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === "P2002" || error.code === "P2034")
  ) {
    throw new AppError({
      statusCode: 409,
      code: "VERSION_CONFLICT",
      message: "Notes were modified by another request. Reload the latest version and try again.",
      cause: error,
    });
  }
  throw error;
}

export class PrismaNotesStore implements NotesStore {
  constructor(private readonly prisma: PrismaClient) {}

  async findLectureScopeForActor(
    lectureId: string,
    actorUserId: string,
  ): Promise<LectureNotesScopeRecord | null> {
    const lecture = await this.prisma.lecture.findUnique({
      where: { id: lectureId },
      include: {
        subject: {
          include: {
            teacherAssignments: {
              where: { teacherId: actorUserId },
              take: 1,
            },
            semester: {
              include: {
                enrollments: {
                  where: {
                    studentId: actorUserId,
                    status: "ACTIVE",
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!lecture) {
      return null;
    }

    const isStudentEnrolled = lecture.subject.semester.enrollments.some(
      (enrollment: { subjectId: string | null }) =>
        enrollment.subjectId === null || enrollment.subjectId === lecture.subjectId,
    );

    return {
      id: lecture.id,
      ownerTeacherId: lecture.ownerTeacherId,
      subjectId: lecture.subjectId,
      courseId: lecture.courseId,
      semesterId: lecture.semesterId,
      processingStatus: lecture.processingStatus as LectureProcessingStatus,
      publicationStatus: lecture.publicationStatus as LecturePublicationStatus,
      deletedAt: lecture.deletedAt,
      purgeAfter: lecture.purgeAfter,
      activeNotesVersionId: lecture.activeNotesVersionId,
      activeTranscriptVersionId: lecture.activeTranscriptVersionId,
      isTeacherAssigned: lecture.subject.teacherAssignments.length > 0,
      isStudentEnrolled,
    };
  }

  private async loadVersionDetail(
    client: PrismaClient | Prisma.TransactionClient,
    where: Prisma.NotesVersionWhereInput,
  ): Promise<NotesDetailDto | null> {
    const row = await client.notesVersion.findFirst({
      where,
      orderBy: { versionNumber: "desc" },
      include: {
        transcriptVersion: { select: { versionNumber: true } },
      },
    });
    return row ? toDetailDto(row) : null;
  }

  async findNotesDetail(lectureId: string, versionId?: string): Promise<NotesDetailDto | null> {
    if (versionId) {
      return this.loadVersionDetail(this.prisma, { id: versionId, lectureId });
    }
    return this.loadVersionDetail(this.prisma, { lectureId, status: "CURRENT" });
  }

  async listNotesVersions(lectureId: string): Promise<NotesVersionSummaryDto[]> {
    const rows = await this.prisma.notesVersion.findMany({
      where: { lectureId },
      orderBy: { versionNumber: "desc" },
      include: {
        transcriptVersion: { select: { versionNumber: true } },
      },
    });
    return rows.map(toSummaryDto);
  }

  async findTargetTranscriptVersionId(
    lectureId: string,
    requestedVersionId?: string,
  ): Promise<{ id: string; versionNumber: number } | null> {
    const row = requestedVersionId
      ? await this.prisma.transcriptVersion.findFirst({
          where: { id: requestedVersionId, lectureId },
          select: { id: true, versionNumber: true },
        })
      : await this.prisma.transcriptVersion.findFirst({
          where: { lectureId, status: "CURRENT" },
          orderBy: { versionNumber: "desc" },
          select: { id: true, versionNumber: true },
        });
    return row;
  }

  private async persistTeacherEditVersion(
    tx: Prisma.TransactionClient,
    params: {
      lectureId: string;
      actorUserId: string;
      base: NotesWithTranscript;
      makeCurrent: boolean;
      content: CreateNotesVersionRequest["content"];
      renderedMarkdown: string;
    },
  ): Promise<NotesDetailDto> {
    const latest = await tx.notesVersion.findFirst({
      where: { lectureId: params.lectureId },
      orderBy: { versionNumber: "desc" },
      select: { versionNumber: true },
    });
    const nextVersionNumber = (latest?.versionNumber ?? params.base.versionNumber) + 1;

    if (params.makeCurrent) {
      await tx.notesVersion.updateMany({
        where: { lectureId: params.lectureId, status: "CURRENT" },
        data: { status: "SUPERSEDED" },
      });
    }

    const created = await tx.notesVersion.create({
      data: {
        lectureId: params.lectureId,
        transcriptVersionId: params.base.transcriptVersionId,
        versionNumber: nextVersionNumber,
        source: "TEACHER_EDIT",
        status: params.makeCurrent ? "CURRENT" : "DRAFT",
        languageMode: params.base.languageMode,
        schemaVersion: params.content.schemaVersion,
        contentJson: params.content as unknown as Prisma.InputJsonValue,
        renderedMarkdown: params.renderedMarkdown,
        providerId: params.base.providerId,
        modelId: params.base.modelId,
        processingRunId: null,
        createdByUserId: params.actorUserId,
      },
      include: {
        transcriptVersion: { select: { versionNumber: true } },
      },
    });

    if (params.makeCurrent) {
      await tx.lecture.update({
        where: { id: params.lectureId },
        data: { activeNotesVersionId: created.id },
      });
    }

    return toDetailDto(created);
  }

  async createVersionFromBase(input: {
    lectureId: string;
    actorUserId: string;
    request: CreateNotesVersionRequest;
    renderedMarkdown: string;
  }): Promise<NotesDetailDto> {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const base = await tx.notesVersion.findFirst({
            where: { id: input.request.baseVersionId, lectureId: input.lectureId },
            include: { transcriptVersion: { select: { versionNumber: true } } },
          });
          if (!base) {
            throw new AppError({
              statusCode: 404,
              code: "NOT_FOUND",
              message: "Base notes version not found.",
            });
          }

          const lecture = await tx.lecture.findUniqueOrThrow({
            where: { id: input.lectureId },
            select: { activeNotesVersionId: true },
          });

          if (
            input.request.makeCurrent &&
            (base.status !== "CURRENT" || lecture.activeNotesVersionId !== base.id)
          ) {
            throw new AppError({
              statusCode: 409,
              code: "VERSION_CONFLICT",
              message:
                "Notes have changed since you loaded them. Reload the latest version before saving.",
            });
          }

          return this.persistTeacherEditVersion(tx, {
            lectureId: input.lectureId,
            actorUserId: input.actorUserId,
            base,
            makeCurrent: input.request.makeCurrent,
            content: input.request.content,
            renderedMarkdown: input.renderedMarkdown,
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      mapTransactionConflict(error);
    }
  }

  async updateCurrentAsNewVersion(input: {
    lectureId: string;
    actorUserId: string;
    request: UpdateNotesRequest;
    renderedMarkdown: string;
  }): Promise<{ detail: NotesDetailDto; fromVersionNumber: number }> {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const current = await tx.notesVersion.findFirst({
            where: { lectureId: input.lectureId, status: "CURRENT" },
            include: { transcriptVersion: { select: { versionNumber: true } } },
          });
          if (!current) {
            throw new AppError({
              statusCode: 404,
              code: "NOT_FOUND",
              message: "No active notes exist for this lecture.",
            });
          }

          if (current.versionNumber !== input.request.ifMatchVersion) {
            throw new AppError({
              statusCode: 409,
              code: "VERSION_CONFLICT",
              message:
                "Notes have changed since you loaded them. Reload the latest version before saving.",
            });
          }

          const detail = await this.persistTeacherEditVersion(tx, {
            lectureId: input.lectureId,
            actorUserId: input.actorUserId,
            base: current,
            makeCurrent: true,
            content: input.request.content,
            renderedMarkdown: input.renderedMarkdown,
          });

          return { detail, fromVersionNumber: current.versionNumber };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      mapTransactionConflict(error);
    }
  }
}
