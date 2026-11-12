import {
  OUTBOX_EVENT_PROCESSING_REQUESTED,
  type AudioLanguageHint,
  type LectureAssetDto,
  type LectureProcessingJobPayload,
  type LecturesListQuery,
  type LectureSummaryDto,
} from "@slate/contracts";
import type { Prisma, PrismaClient } from "@slate/database";
import type {
  LecturesStore,
  StoredLectureAccessRecord,
  StoredUploadSessionRecord,
  SubjectScopeLookup,
} from "../services/lectures-service.js";
import type { AuthenticatedUser } from "../types/express.d.ts";

export const LECTURE_SUMMARY_INCLUDE = {
  course: { select: { code: true, title: true } },
  semester: { select: { code: true, name: true } },
  subject: { select: { code: true, title: true } },
  ownerTeacher: { select: { displayName: true } },
} as const;

export function toLectureSummaryDto(row: {
  id: string;
  title: string;
  description: string;
  languageHint: AudioLanguageHint;
  lectureDate: Date | null;
  courseId: string;
  semesterId: string;
  subjectId: string;
  ownerTeacherId: string;
  processingStatus: LectureSummaryDto["processingStatus"];
  publicationStatus: LectureSummaryDto["publicationStatus"];
  publishedAt: Date | null;
  durationMs: number | null;
  createdAt: Date;
  updatedAt: Date;
  course: { code: string; title: string };
  semester: { code: string; name: string };
  subject: { code: string; title: string };
  ownerTeacher: { displayName: string };
}): LectureSummaryDto {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    languageHint: row.languageHint,
    lectureDate: row.lectureDate ? row.lectureDate.toISOString().slice(0, 10) : null,
    courseId: row.courseId,
    courseCode: row.course.code,
    courseTitle: row.course.title,
    semesterId: row.semesterId,
    semesterCode: row.semester.code,
    semesterName: row.semester.name,
    subjectId: row.subjectId,
    subjectCode: row.subject.code,
    subjectTitle: row.subject.title,
    ownerTeacherId: row.ownerTeacherId,
    ownerTeacherName: row.ownerTeacher.displayName,
    processingStatus: row.processingStatus,
    publicationStatus: row.publicationStatus,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    durationMs: row.durationMs,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toUploadSessionRecord(row: {
  id: string;
  teacherId: string;
  courseId: string;
  semesterId: string;
  subjectId: string;
  title: string;
  description: string;
  languageHint: AudioLanguageHint;
  lectureDate: Date | null;
  declaredFilename: string;
  declaredMimeType: string;
  declaredSizeBytes: number;
  storageKey: string;
  uploadedSizeBytes: number | null;
  uploadedSha256: string | null;
  status: "PENDING" | "UPLOADED" | "COMPLETED" | "EXPIRED" | "CANCELLED";
  expiresAt: Date;
}): StoredUploadSessionRecord {
  return {
    id: row.id,
    teacherId: row.teacherId,
    courseId: row.courseId,
    semesterId: row.semesterId,
    subjectId: row.subjectId,
    title: row.title,
    description: row.description,
    languageHint: row.languageHint,
    lectureDate: row.lectureDate,
    declaredFilename: row.declaredFilename,
    declaredMimeType: row.declaredMimeType,
    declaredSizeBytes: row.declaredSizeBytes,
    storageKey: row.storageKey,
    uploadedSizeBytes: row.uploadedSizeBytes,
    uploadedSha256: row.uploadedSha256,
    status: row.status,
    expiresAt: row.expiresAt,
  };
}

export class PrismaLecturesStore implements LecturesStore {
  constructor(private readonly prisma: PrismaClient) {}

  async getSubjectScope(
    subjectId: string,
    actorUserId: string,
  ): Promise<SubjectScopeLookup | null> {
    const subject = await this.prisma.subject.findUnique({
      where: { id: subjectId },
      include: {
        semester: {
          include: {
            course: { select: { id: true, isArchived: true } },
            enrollments: {
              where: { studentId: actorUserId, status: "ACTIVE" },
              select: { subjectId: true },
            },
          },
        },
        teacherAssignments: {
          where: { teacherId: actorUserId },
          select: { id: true },
        },
      },
    });
    if (!subject) return null;

    const isStudentEnrolled = subject.semester.enrollments.some(
      (en) => en.subjectId === null || en.subjectId === subject.id,
    );

    return {
      subjectId: subject.id,
      semesterId: subject.semesterId,
      courseId: subject.semester.course.id,
      subjectArchived: subject.isArchived,
      semesterActive: subject.semester.isActive,
      courseArchived: subject.semester.course.isArchived,
      isTeacherAssigned: subject.teacherAssignments.length > 0,
      isStudentEnrolled,
    };
  }

  async createUploadSession(input: {
    id: string;
    teacherId: string;
    courseId: string;
    semesterId: string;
    subjectId: string;
    title: string;
    description: string;
    languageHint: AudioLanguageHint;
    lectureDate: Date | null;
    declaredFilename: string;
    declaredMimeType: string;
    declaredSizeBytes: number;
    storageKey: string;
    expiresAt: Date;
  }): Promise<StoredUploadSessionRecord> {
    const row = await this.prisma.uploadSession.create({ data: input });
    return toUploadSessionRecord(row);
  }

  async findUploadSessionById(uploadId: string): Promise<StoredUploadSessionRecord | null> {
    const row = await this.prisma.uploadSession.findUnique({ where: { id: uploadId } });
    return row ? toUploadSessionRecord(row) : null;
  }

  async markUploadSessionUploaded(input: {
    uploadId: string;
    sizeBytes: number;
    sha256: string;
    mimeType: string;
  }): Promise<StoredUploadSessionRecord> {
    const row = await this.prisma.uploadSession.update({
      where: { id: input.uploadId },
      data: {
        status: "UPLOADED",
        uploadedSizeBytes: input.sizeBytes,
        uploadedSha256: input.sha256,
        declaredMimeType: input.mimeType,
      },
    });
    return toUploadSessionRecord(row);
  }

  async cancelUploadSession(uploadId: string): Promise<void> {
    await this.prisma.uploadSession.update({
      where: { id: uploadId },
      data: { status: "CANCELLED" },
    });
  }

  async finalizeUploadIntoLecture(input: {
    uploadId: string;
    lectureId: string;
    assetId: string;
    runId: string;
    outboxEventId: string;
    mimeType: string;
    sizeBytes: number;
    sha256: string;
    durationMs: number;
  }): Promise<{ summary: LectureSummaryDto; initialJob: LectureProcessingJobPayload }> {
    const created = await this.prisma.$transaction(async (tx) => {
      const session = await tx.uploadSession.findUniqueOrThrow({ where: { id: input.uploadId } });
      const initialJob: LectureProcessingJobPayload = {
        outboxEventId: input.outboxEventId,
        lectureId: input.lectureId,
        runId: input.runId,
        triggerType: "INITIAL_UPLOAD",
        requestedByUserId: session.teacherId,
      };

      const lecture = await tx.lecture.create({
        data: {
          id: input.lectureId,
          title: session.title,
          description: session.description,
          languageHint: session.languageHint,
          lectureDate: session.lectureDate,
          courseId: session.courseId,
          semesterId: session.semesterId,
          subjectId: session.subjectId,
          ownerTeacherId: session.teacherId,
          processingStatus: "QUEUED",
          publicationStatus: "DRAFT",
          durationMs: input.durationMs,
        },
        include: LECTURE_SUMMARY_INCLUDE,
      });

      await tx.lectureAsset.create({
        data: {
          id: input.assetId,
          lectureId: lecture.id,
          kind: "ORIGINAL_AUDIO",
          storageKey: session.storageKey,
          mimeType: input.mimeType,
          originalFilename: session.declaredFilename,
          sizeBytes: input.sizeBytes,
          sha256: input.sha256,
          durationMs: input.durationMs,
        },
      });

      await tx.uploadSession.update({
        where: { id: session.id },
        data: {
          status: "COMPLETED",
          lectureId: lecture.id,
        },
      });

      await tx.processingRun.create({
        data: {
          id: input.runId,
          lectureId: lecture.id,
          triggerType: "INITIAL_UPLOAD",
          status: "QUEUED",
          currentStage: "QUEUED",
          progressPercent: 0,
          stageMessage: "Queued for audio processing",
          createdByUserId: session.teacherId,
        },
      });

      await tx.outboxEvent.create({
        data: {
          id: input.outboxEventId,
          eventType: OUTBOX_EVENT_PROCESSING_REQUESTED,
          aggregateType: "PROCESSING_RUN",
          aggregateId: input.runId,
          payload: initialJob as unknown as Prisma.InputJsonValue,
          status: "PENDING",
        },
      });

      return { lecture, initialJob };
    });

    return {
      summary: toLectureSummaryDto(created.lecture),
      initialJob: created.initialJob,
    };
  }

  async listLecturesForActor(
    actor: AuthenticatedUser,
    query: LecturesListQuery,
  ): Promise<LectureSummaryDto[]> {
    const searchTerm = (query.q ?? query.search)?.trim();
    const andConditions: Prisma.LectureWhereInput[] = [];

    if (query.dateFrom || query.dateTo) {
      andConditions.push({
        lectureDate: {
          ...(query.dateFrom ? { gte: new Date(`${query.dateFrom}T00:00:00.000Z`) } : {}),
          ...(query.dateTo ? { lte: new Date(`${query.dateTo}T00:00:00.000Z`) } : {}),
        },
      });
    }

    if (searchTerm) {
      andConditions.push({
        OR: [
          { title: { contains: searchTerm, mode: "insensitive" } },
          { description: { contains: searchTerm, mode: "insensitive" } },
          { subject: { title: { contains: searchTerm, mode: "insensitive" } } },
          {
            transcriptVersions: {
              some: {
                status: "CURRENT",
                segments: {
                  some: {
                    text: { contains: searchTerm, mode: "insensitive" },
                  },
                },
              },
            },
          },
          {
            notesVersions: {
              some: {
                status: "CURRENT",
                renderedMarkdown: { contains: searchTerm, mode: "insensitive" },
              },
            },
          },
        ],
      });
    }

    if (actor.role === "TEACHER") {
      andConditions.push({
        OR: [
          { ownerTeacherId: actor.id },
          {
            subject: {
              teacherAssignments: { some: { teacherId: actor.id } },
            },
          },
        ],
      });
    } else if (actor.role === "STUDENT") {
      andConditions.push({
        OR: [
          {
            subject: {
              enrollments: { some: { studentId: actor.id, status: "ACTIVE" } },
            },
          },
          {
            semester: {
              enrollments: {
                some: { studentId: actor.id, status: "ACTIVE", subjectId: null },
              },
            },
          },
        ],
      });
    }

    const rows = await this.prisma.lecture.findMany({
      where: {
        deletedAt: null,
        publicationStatus:
          actor.role === "STUDENT"
            ? "PUBLISHED"
            : query.publicationStatus
              ? query.publicationStatus
              : { not: "TRASHED" },
        ...(query.subjectId ? { subjectId: query.subjectId } : {}),
        ...(query.semesterId ? { semesterId: query.semesterId } : {}),
        ...(query.courseId ? { courseId: query.courseId } : {}),
        ...(query.processingStatus ? { processingStatus: query.processingStatus } : {}),
        ...(andConditions.length > 0 ? { AND: andConditions } : {}),
      },
      include: LECTURE_SUMMARY_INCLUDE,
      orderBy: [{ createdAt: "desc" }],
    });

    return rows.map(toLectureSummaryDto);
  }

  async findLectureForActor(
    lectureId: string,
    actorUserId: string,
  ): Promise<StoredLectureAccessRecord | null> {
    const row = await this.prisma.lecture.findUnique({
      where: { id: lectureId },
      include: {
        ...LECTURE_SUMMARY_INCLUDE,
        assets: { orderBy: { createdAt: "asc" } },
        subject: {
          include: {
            teacherAssignments: {
              where: { teacherId: actorUserId },
              select: { id: true },
            },
            enrollments: {
              where: { studentId: actorUserId, status: "ACTIVE" },
              select: { id: true },
            },
          },
        },
        semester: {
          include: {
            enrollments: {
              where: { studentId: actorUserId, status: "ACTIVE", subjectId: null },
              select: { id: true },
            },
          },
        },
      },
    });
    if (!row) return null;

    const assets: LectureAssetDto[] = row.assets.map((asset) => ({
      id: asset.id,
      kind: asset.kind,
      mimeType: asset.mimeType,
      originalFilename: asset.originalFilename,
      sizeBytes: asset.sizeBytes,
      durationMs: asset.durationMs,
      createdAt: asset.createdAt.toISOString(),
    }));

    const chosenAudio =
      row.assets.find((a) => a.kind === "ORIGINAL_AUDIO") ??
      row.assets.find((a) => a.kind === "PREPROCESSED_WAV") ??
      null;

    return {
      summary: toLectureSummaryDto(row),
      assets,
      deletedAt: row.deletedAt,
      purgeAfter: row.purgeAfter,
      activeTranscriptVersionId: row.activeTranscriptVersionId,
      activeNotesVersionId: row.activeNotesVersionId,
      audioAsset: chosenAudio
        ? {
            storageKey: chosenAudio.storageKey,
            mimeType: chosenAudio.mimeType,
            originalFilename: chosenAudio.originalFilename,
            sizeBytes: chosenAudio.sizeBytes,
          }
        : null,
      isTeacherAssigned: row.subject.teacherAssignments.length > 0,
      isStudentEnrolled: row.subject.enrollments.length > 0 || row.semester.enrollments.length > 0,
    };
  }

  async publishLecture(input: {
    lectureId: string;
    publishedById: string;
    publishedAt: Date;
  }): Promise<LectureSummaryDto> {
    const updated = await this.prisma.lecture.update({
      where: { id: input.lectureId },
      data: {
        publicationStatus: "PUBLISHED",
        processingStatus: "COMPLETED",
        publishedById: input.publishedById,
        publishedAt: input.publishedAt,
      },
      include: LECTURE_SUMMARY_INCLUDE,
    });
    return toLectureSummaryDto(updated);
  }

  async unpublishLecture(input: { lectureId: string }): Promise<LectureSummaryDto> {
    const updated = await this.prisma.lecture.update({
      where: { id: input.lectureId },
      data: {
        publicationStatus: "UNPUBLISHED",
      },
      include: LECTURE_SUMMARY_INCLUDE,
    });
    return toLectureSummaryDto(updated);
  }
}
