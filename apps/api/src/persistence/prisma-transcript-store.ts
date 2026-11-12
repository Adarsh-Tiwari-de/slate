import type {
  LectureProcessingStatus,
  LecturePublicationStatus,
  TranscriptDetailDto,
  TranscriptLanguageMode,
  TranscriptSegmentDto,
  TranscriptSource,
  TranscriptSpeakerDto,
  TranscriptSpeakerKind,
  TranscriptVersionStatus,
  TranscriptVersionSummaryDto,
} from "@slate/contracts";
import {
  Prisma,
  type PrismaClient,
  type TranscriptSegment,
  type TranscriptSpeaker,
  type TranscriptVersion,
} from "@slate/database";
import { AppError } from "../lib/errors.js";
import type {
  CreateTranscriptVersionStoreInput,
  LectureTranscriptScopeRecord,
  TranscriptStore,
  UpdateTranscriptSegmentStoreInput,
  UpdateTranscriptSpeakerStoreInput,
} from "../services/transcript-service.js";

function toVersionSummaryDto(row: TranscriptVersion): TranscriptVersionSummaryDto {
  return {
    id: row.id,
    lectureId: row.lectureId,
    versionNumber: row.versionNumber,
    source: row.source as TranscriptSource,
    status: row.status as TranscriptVersionStatus,
    languageDetected: row.languageDetected,
    languageMode: row.languageMode as TranscriptLanguageMode,
    providerId: row.providerId,
    modelId: row.modelId,
    processingRunId: row.processingRunId,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt.toISOString(),
  };
}

function toSpeakerDto(row: TranscriptSpeaker): TranscriptSpeakerDto {
  return {
    id: row.id,
    providerLabel: row.providerLabel,
    displayLabel: row.displayLabel,
    speakerKind: row.speakerKind as TranscriptSpeakerKind,
    isPrimaryTeacher: row.isPrimaryTeacher,
    referenceMatchMethod: row.referenceMatchMethod,
  };
}

function toSegmentDto(row: TranscriptSegment): TranscriptSegmentDto {
  return {
    id: row.id,
    sequenceNumber: row.sequenceNumber,
    startMs: row.startMs,
    endMs: row.endMs,
    text: row.text,
    languageCode: row.languageCode,
    speakerId: row.speakerId,
    confidence: row.confidence,
    isEdited: row.isEdited,
    overlapGroup: row.overlapGroup,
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
      message:
        "The transcript was modified by another request. Reload the latest version and try again.",
      cause: error,
    });
  }
  throw error;
}

type VersionWithDetails = Prisma.TranscriptVersionGetPayload<{
  include: { speakers: true; segments: true };
}>;

interface ClonedSegmentSeed {
  startMs: number;
  endMs: number;
  text: string;
  languageCode: string | null;
  oldSpeakerId: string | null;
  confidence: number | null;
  isEdited: boolean;
  overlapGroup: string | null;
}

export class PrismaTranscriptStore implements TranscriptStore {
  constructor(private readonly prisma: PrismaClient) {}

  async findLectureScopeForActor(
    lectureId: string,
    actorUserId: string,
  ): Promise<LectureTranscriptScopeRecord | null> {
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
      activeTranscriptVersionId: lecture.activeTranscriptVersionId,
      isTeacherAssigned: lecture.subject.teacherAssignments.length > 0,
      isStudentEnrolled,
    };
  }

  private async loadVersionDetail(
    client: PrismaClient | Prisma.TransactionClient,
    where: Prisma.TranscriptVersionWhereInput,
  ): Promise<TranscriptDetailDto | null> {
    const version = await client.transcriptVersion.findFirst({
      where,
      orderBy: { versionNumber: "desc" },
      include: {
        speakers: {
          orderBy: [{ isPrimaryTeacher: "desc" }, { displayLabel: "asc" }, { id: "asc" }],
        },
        segments: {
          orderBy: { sequenceNumber: "asc" },
        },
      },
    });

    if (!version) {
      return null;
    }

    return {
      lectureId: version.lectureId,
      version: toVersionSummaryDto(version),
      speakers: version.speakers.map(toSpeakerDto),
      segments: version.segments.map(toSegmentDto),
    };
  }

  async findTranscriptDetail(
    lectureId: string,
    versionId?: string,
  ): Promise<TranscriptDetailDto | null> {
    if (versionId) {
      return this.loadVersionDetail(this.prisma, { id: versionId, lectureId });
    }
    return this.loadVersionDetail(this.prisma, { lectureId, status: "CURRENT" });
  }

  async listTranscriptVersions(lectureId: string): Promise<TranscriptVersionSummaryDto[]> {
    const rows = await this.prisma.transcriptVersion.findMany({
      where: { lectureId },
      orderBy: { versionNumber: "desc" },
    });
    return rows.map(toVersionSummaryDto);
  }

  private async cloneIntoNewVersion(
    tx: Prisma.TransactionClient,
    params: {
      lectureId: string;
      actorUserId: string;
      base: VersionWithDetails;
      makeCurrent: boolean;
      segments: ClonedSegmentSeed[];
      speakerOverrides?: (speaker: TranscriptSpeaker) => {
        displayLabel: string;
        speakerKind: TranscriptSpeakerKind;
        isPrimaryTeacher: boolean;
      };
    },
  ): Promise<TranscriptDetailDto> {
    const latest = await tx.transcriptVersion.findFirst({
      where: { lectureId: params.lectureId },
      orderBy: { versionNumber: "desc" },
      select: { versionNumber: true },
    });
    const nextVersionNumber = (latest?.versionNumber ?? params.base.versionNumber) + 1;

    if (params.makeCurrent) {
      await tx.transcriptVersion.updateMany({
        where: { lectureId: params.lectureId, status: "CURRENT" },
        data: { status: "SUPERSEDED" },
      });
    }

    const createdVersion = await tx.transcriptVersion.create({
      data: {
        lectureId: params.lectureId,
        versionNumber: nextVersionNumber,
        source: "TEACHER_EDIT",
        status: params.makeCurrent ? "CURRENT" : "DRAFT",
        languageDetected: params.base.languageDetected,
        languageMode: params.base.languageMode,
        providerId: params.base.providerId,
        modelId: params.base.modelId,
        provenanceJson:
          params.base.provenanceJson === null
            ? Prisma.JsonNull
            : (params.base.provenanceJson as Prisma.InputJsonValue),
        processingRunId: null,
        createdByUserId: params.actorUserId,
      },
    });

    const speakerIdMap = new Map<string, string>();
    for (const speaker of params.base.speakers) {
      const overrides = params.speakerOverrides ? params.speakerOverrides(speaker) : null;
      const clonedSpeaker = await tx.transcriptSpeaker.create({
        data: {
          transcriptVersionId: createdVersion.id,
          providerLabel: speaker.providerLabel,
          displayLabel: overrides?.displayLabel ?? speaker.displayLabel,
          speakerKind: overrides?.speakerKind ?? speaker.speakerKind,
          isPrimaryTeacher: overrides?.isPrimaryTeacher ?? speaker.isPrimaryTeacher,
          referenceMatchMethod: speaker.referenceMatchMethod,
        },
      });
      speakerIdMap.set(speaker.id, clonedSpeaker.id);
    }

    if (params.segments.length > 0) {
      await tx.transcriptSegment.createMany({
        data: params.segments.map((seg, i) => ({
          transcriptVersionId: createdVersion.id,
          sequenceNumber: i,
          startMs: seg.startMs,
          endMs: seg.endMs,
          text: seg.text,
          languageCode: seg.languageCode,
          speakerId: seg.oldSpeakerId ? (speakerIdMap.get(seg.oldSpeakerId) ?? null) : null,
          confidence: seg.confidence,
          isEdited: seg.isEdited,
          overlapGroup: seg.overlapGroup,
        })),
      });
    }

    if (params.makeCurrent) {
      await tx.lecture.update({
        where: { id: params.lectureId },
        data: { activeTranscriptVersionId: createdVersion.id },
      });
    }

    const detail = await this.loadVersionDetail(tx, { id: createdVersion.id });
    if (!detail) {
      throw new Error("Created transcript version could not be reloaded.");
    }
    return detail;
  }

  private async loadVersionWithDetails(
    tx: Prisma.TransactionClient,
    where: Prisma.TranscriptVersionWhereInput,
  ): Promise<VersionWithDetails | null> {
    return tx.transcriptVersion.findFirst({
      where,
      include: {
        speakers: {
          orderBy: [{ isPrimaryTeacher: "desc" }, { displayLabel: "asc" }, { id: "asc" }],
        },
        segments: {
          orderBy: { sequenceNumber: "asc" },
        },
      },
    });
  }

  async createVersionFromBase(input: CreateTranscriptVersionStoreInput): Promise<{
    detail: TranscriptDetailDto;
    editedSegmentCount: number;
  }> {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const base = await this.loadVersionWithDetails(tx, {
            id: input.request.baseVersionId,
            lectureId: input.lectureId,
          });
          if (!base) {
            throw new AppError({
              statusCode: 404,
              code: "NOT_FOUND",
              message: "Base transcript version not found.",
            });
          }

          const lecture = await tx.lecture.findUniqueOrThrow({
            where: { id: input.lectureId },
            select: { activeTranscriptVersionId: true },
          });

          if (
            input.request.makeCurrent &&
            (base.status !== "CURRENT" || lecture.activeTranscriptVersionId !== base.id)
          ) {
            throw new AppError({
              statusCode: 409,
              code: "VERSION_CONFLICT",
              message:
                "The transcript has changed since you loaded it. Reload the latest version before saving.",
            });
          }

          const speakerIds = new Set(base.speakers.map((sp) => sp.id));
          const baseSegmentMap = new Map(base.segments.map((seg) => [seg.id, seg]));
          let editedSegmentCount = 0;

          const segmentSeeds: ClonedSegmentSeed[] = input.request.segments
            ? input.request.segments.map((incoming, i) => {
                if (incoming.speakerId !== null && !speakerIds.has(incoming.speakerId)) {
                  throw new AppError({
                    statusCode: 400,
                    code: "VALIDATION_ERROR",
                    message: "Transcript segment references an unknown speaker for this version.",
                    fields: {
                      [`segments.${i}.speakerId`]: "Speaker does not exist on base version.",
                    },
                  });
                }

                let baseSeg: TranscriptSegment | undefined;
                if (incoming.segmentId) {
                  baseSeg = baseSegmentMap.get(incoming.segmentId);
                  if (!baseSeg) {
                    throw new AppError({
                      statusCode: 400,
                      code: "VALIDATION_ERROR",
                      message: "Transcript segment does not belong to the selected base version.",
                      fields: {
                        [`segments.${i}.segmentId`]: "Segment does not exist on base version.",
                      },
                    });
                  }
                }

                const nextLanguage =
                  incoming.languageCode !== undefined
                    ? incoming.languageCode
                    : (baseSeg?.languageCode ?? null);
                const changed =
                  !baseSeg ||
                  incoming.text !== baseSeg.text ||
                  incoming.speakerId !== baseSeg.speakerId ||
                  incoming.startMs !== baseSeg.startMs ||
                  incoming.endMs !== baseSeg.endMs ||
                  nextLanguage !== baseSeg.languageCode;
                if (changed) {
                  editedSegmentCount++;
                }

                return {
                  startMs: incoming.startMs,
                  endMs: incoming.endMs,
                  text: incoming.text,
                  languageCode: nextLanguage,
                  oldSpeakerId: incoming.speakerId,
                  confidence: baseSeg?.confidence ?? null,
                  isEdited: (baseSeg?.isEdited ?? false) || changed,
                  overlapGroup: baseSeg?.overlapGroup ?? null,
                };
              })
            : base.segments.map((seg) => ({
                startMs: seg.startMs,
                endMs: seg.endMs,
                text: seg.text,
                languageCode: seg.languageCode,
                oldSpeakerId: seg.speakerId,
                confidence: seg.confidence,
                isEdited: seg.isEdited,
                overlapGroup: seg.overlapGroup,
              }));

          const detail = await this.cloneIntoNewVersion(tx, {
            lectureId: input.lectureId,
            actorUserId: input.actorUserId,
            base,
            makeCurrent: input.request.makeCurrent,
            segments: segmentSeeds,
          });

          return { detail, editedSegmentCount };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      mapTransactionConflict(error);
    }
  }

  async updateSegmentAsNewVersion(
    input: UpdateTranscriptSegmentStoreInput,
  ): Promise<{ detail: TranscriptDetailDto; fromVersionNumber: number }> {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const current = await this.loadVersionWithDetails(tx, {
            lectureId: input.lectureId,
            status: "CURRENT",
          });
          if (!current) {
            throw new AppError({
              statusCode: 404,
              code: "NOT_FOUND",
              message: "No active transcript exists for this lecture.",
            });
          }

          if (current.versionNumber !== input.request.ifMatchVersion) {
            throw new AppError({
              statusCode: 409,
              code: "VERSION_CONFLICT",
              message:
                "The transcript has changed since you loaded it. Reload the latest version before editing this segment.",
            });
          }

          const targetSegment = current.segments.find((s) => s.id === input.segmentId);
          if (!targetSegment) {
            throw new AppError({
              statusCode: 404,
              code: "NOT_FOUND",
              message: "Transcript segment not found in current version.",
            });
          }

          const nextStartMs = input.request.startMs ?? targetSegment.startMs;
          const nextEndMs = input.request.endMs ?? targetSegment.endMs;
          if (nextEndMs < nextStartMs) {
            throw new AppError({
              statusCode: 400,
              code: "VALIDATION_ERROR",
              message: "Segment end timestamp cannot be earlier than start timestamp.",
              fields: { endMs: "endMs must be greater than or equal to startMs." },
            });
          }

          const speakerExists =
            input.request.speakerId === undefined ||
            input.request.speakerId === null ||
            current.speakers.some((sp) => sp.id === input.request.speakerId);
          if (!speakerExists) {
            throw new AppError({
              statusCode: 400,
              code: "VALIDATION_ERROR",
              message: "Selected speaker does not exist in this transcript version.",
              fields: { speakerId: "Unknown speaker." },
            });
          }

          const segmentSeeds: ClonedSegmentSeed[] = current.segments.map((seg) => {
            const isTarget = seg.id === input.segmentId;
            return {
              startMs: isTarget ? nextStartMs : seg.startMs,
              endMs: isTarget ? nextEndMs : seg.endMs,
              text: isTarget ? (input.request.text ?? seg.text) : seg.text,
              languageCode: isTarget
                ? input.request.languageCode !== undefined
                  ? input.request.languageCode
                  : seg.languageCode
                : seg.languageCode,
              oldSpeakerId: isTarget
                ? input.request.speakerId !== undefined
                  ? input.request.speakerId
                  : seg.speakerId
                : seg.speakerId,
              confidence: seg.confidence,
              isEdited: isTarget ? true : seg.isEdited,
              overlapGroup: seg.overlapGroup,
            };
          });

          const detail = await this.cloneIntoNewVersion(tx, {
            lectureId: input.lectureId,
            actorUserId: input.actorUserId,
            base: current,
            makeCurrent: true,
            segments: segmentSeeds,
          });

          return { detail, fromVersionNumber: current.versionNumber };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      mapTransactionConflict(error);
    }
  }

  async updateSpeakerAsNewVersion(
    input: UpdateTranscriptSpeakerStoreInput,
  ): Promise<{ detail: TranscriptDetailDto; fromVersionNumber: number }> {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const current = await this.loadVersionWithDetails(tx, {
            lectureId: input.lectureId,
            status: "CURRENT",
          });
          if (!current) {
            throw new AppError({
              statusCode: 404,
              code: "NOT_FOUND",
              message: "No active transcript exists for this lecture.",
            });
          }

          if (current.versionNumber !== input.request.ifMatchVersion) {
            throw new AppError({
              statusCode: 409,
              code: "VERSION_CONFLICT",
              message:
                "The transcript has changed since you loaded it. Reload the latest version before updating speakers.",
            });
          }

          if (!current.speakers.some((sp) => sp.id === input.speakerId)) {
            throw new AppError({
              statusCode: 404,
              code: "NOT_FOUND",
              message: "Transcript speaker not found in current version.",
            });
          }

          const segmentSeeds: ClonedSegmentSeed[] = current.segments.map((seg) => ({
            startMs: seg.startMs,
            endMs: seg.endMs,
            text: seg.text,
            languageCode: seg.languageCode,
            oldSpeakerId: seg.speakerId,
            confidence: seg.confidence,
            isEdited: seg.isEdited,
            overlapGroup: seg.overlapGroup,
          }));

          const detail = await this.cloneIntoNewVersion(tx, {
            lectureId: input.lectureId,
            actorUserId: input.actorUserId,
            base: current,
            makeCurrent: true,
            segments: segmentSeeds,
            speakerOverrides: (speaker) => {
              const isTarget = speaker.id === input.speakerId;
              let nextIsPrimary = speaker.isPrimaryTeacher;
              if (input.request.isPrimaryTeacher === true) {
                nextIsPrimary = isTarget;
              } else if (isTarget && input.request.isPrimaryTeacher === false) {
                nextIsPrimary = false;
              }
              return {
                displayLabel: isTarget
                  ? (input.request.displayLabel ?? speaker.displayLabel)
                  : speaker.displayLabel,
                speakerKind: isTarget
                  ? (input.request.speakerKind ?? speaker.speakerKind)
                  : speaker.speakerKind,
                isPrimaryTeacher: nextIsPrimary,
              };
            },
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
