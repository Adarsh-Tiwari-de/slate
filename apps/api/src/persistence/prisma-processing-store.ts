import {
  OUTBOX_EVENT_PROCESSING_REQUESTED,
  type AdminJobSummaryDto,
  type AdminJobsListQuery,
  type LectureProcessingJobPayload,
  type LectureProcessingStatus,
  type LecturePublicationStatus,
  type ProcessingRunDto,
  type ProcessingRunStatus,
  type ProcessingTriggerType,
} from "@slate/contracts";
import { Prisma, type PrismaClient, type ProcessingRun } from "@slate/database";
import { AppError } from "../lib/errors.js";
import type {
  LectureProcessingScopeRecord,
  ProcessingStore,
} from "../services/processing-service.js";

function toProcessingRunDto(row: ProcessingRun): ProcessingRunDto {
  return {
    id: row.id,
    lectureId: row.lectureId,
    triggerType: row.triggerType,
    status: row.status,
    currentStage: row.currentStage,
    progressPercent: row.progressPercent,
    stageMessage: row.stageMessage,
    attemptCount: row.attemptCount,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
    errorCode: row.errorCode,
    safeErrorMessage: row.safeErrorMessage,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PrismaProcessingStore implements ProcessingStore {
  constructor(private readonly prisma: PrismaClient) {}

  async findLectureScopeForActor(
    lectureId: string,
    actorUserId: string,
  ): Promise<LectureProcessingScopeRecord | null> {
    const lecture = await this.prisma.lecture.findUnique({
      where: { id: lectureId },
      include: {
        processingRuns: {
          orderBy: { createdAt: "desc" },
          take: 25,
        },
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

    const runs = lecture.processingRuns.map(toProcessingRunDto);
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
      isTeacherAssigned: lecture.subject.teacherAssignments.length > 0,
      isStudentEnrolled,
      latestRun: runs[0] ?? null,
      runs,
    };
  }

  async createRetryRunWithOutbox(input: {
    lectureId: string;
    runId: string;
    outboxEventId: string;
    triggerType: ProcessingTriggerType;
    requestedByUserId: string;
    stageMessage: string;
    providerSnapshot?: Record<string, unknown>;
  }): Promise<{
    run: ProcessingRunDto;
    job: LectureProcessingJobPayload;
    lectureProcessingStatus: LectureProcessingStatus;
  }> {
    const jobPayload: LectureProcessingJobPayload = {
      outboxEventId: input.outboxEventId,
      lectureId: input.lectureId,
      runId: input.runId,
      triggerType: input.triggerType,
      requestedByUserId: input.requestedByUserId,
    };

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const lecture = await tx.lecture.update({
          where: { id: input.lectureId },
          data: { processingStatus: "QUEUED" },
        });

        const run = await tx.processingRun.create({
          data: {
            id: input.runId,
            lectureId: input.lectureId,
            triggerType: input.triggerType,
            status: "QUEUED",
            currentStage: "QUEUED",
            progressPercent: 0,
            stageMessage: input.stageMessage,
            ...(input.providerSnapshot
              ? { providerSnapshot: input.providerSnapshot as Prisma.InputJsonValue }
              : {}),
            createdByUserId: input.requestedByUserId,
          },
        });

        await tx.outboxEvent.create({
          data: {
            id: input.outboxEventId,
            eventType: OUTBOX_EVENT_PROCESSING_REQUESTED,
            aggregateType: "PROCESSING_RUN",
            aggregateId: run.id,
            payload: jobPayload as unknown as Prisma.InputJsonValue,
            status: "PENDING",
          },
        });

        return {
          run: toProcessingRunDto(run),
          job: jobPayload,
          lectureProcessingStatus: lecture.processingStatus as LectureProcessingStatus,
        };
      });

      return result;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new AppError({
          statusCode: 409,
          code: "CONFLICT",
          message: "Processing is already active for this lecture.",
        });
      }
      throw error;
    }
  }

  async cancelActiveProcessingRun(input: {
    lectureId: string;
    cancelledByUserId: string;
  }): Promise<{
    run: ProcessingRunDto;
    lectureProcessingStatus: LectureProcessingStatus;
  } | null> {
    return this.prisma.$transaction(async (tx) => {
      const activeRun = await tx.processingRun.findFirst({
        where: {
          lectureId: input.lectureId,
          status: { in: ["QUEUED", "RUNNING"] },
        },
        orderBy: { createdAt: "desc" },
      });

      if (!activeRun) {
        return null;
      }

      const now = new Date();
      const updatedRun = await tx.processingRun.update({
        where: { id: activeRun.id },
        data: {
          status: "CANCELLED",
          currentStage: "CANCELLED",
          finishedAt: now,
          stageMessage: "Processing cancelled.",
          safeErrorMessage: null,
        },
      });

      const lecture = await tx.lecture.update({
        where: { id: input.lectureId },
        data: { processingStatus: "CANCELLED" },
      });

      return {
        run: toProcessingRunDto(updatedRun),
        lectureProcessingStatus: lecture.processingStatus as LectureProcessingStatus,
      };
    });
  }

  async markOutboxPublished(outboxEventId: string): Promise<void> {
    await this.prisma.outboxEvent.updateMany({
      where: {
        id: outboxEventId,
        status: "PENDING",
      },
      data: {
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
  }

  async listAdminJobs(query: AdminJobsListQuery): Promise<AdminJobSummaryDto[]> {
    const rows = await this.prisma.processingRun.findMany({
      where: {
        status: query.status as ProcessingRunStatus | undefined,
        lectureId: query.lectureId,
      },
      orderBy: { createdAt: "desc" },
      take: query.limit,
      include: {
        lecture: {
          include: {
            subject: true,
            ownerTeacher: true,
          },
        },
      },
    });

    return rows.map((row) => ({
      ...toProcessingRunDto(row),
      lectureTitle: row.lecture.title,
      lectureProcessingStatus: row.lecture.processingStatus as LectureProcessingStatus,
      subjectCode: row.lecture.subject.code,
      subjectTitle: row.lecture.subject.title,
      ownerTeacherName: row.lecture.ownerTeacher.displayName,
    }));
  }

  async findAdminJobById(runId: string): Promise<AdminJobSummaryDto | null> {
    const row = await this.prisma.processingRun.findUnique({
      where: { id: runId },
      include: {
        lecture: {
          include: {
            subject: true,
            ownerTeacher: true,
          },
        },
      },
    });
    if (!row) {
      return null;
    }

    return {
      ...toProcessingRunDto(row),
      lectureTitle: row.lecture.title,
      lectureProcessingStatus: row.lecture.processingStatus as LectureProcessingStatus,
      subjectCode: row.lecture.subject.code,
      subjectTitle: row.lecture.subject.title,
      ownerTeacherName: row.lecture.ownerTeacher.displayName,
    };
  }
}
