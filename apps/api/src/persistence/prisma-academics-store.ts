import type {
  AdminUserDto,
  AssignmentsListQuery,
  CourseDto,
  CoursesListQuery,
  CreateCourseRequest,
  CreateSemesterRequest,
  CreateSubjectRequest,
  EnrollmentsListQuery,
  ScopedSubjectDto,
  SemesterDto,
  SemestersListQuery,
  StudentEnrollmentDto,
  SubjectDto,
  SubjectsListQuery,
  TeacherAssignmentDto,
  UpdateCourseRequest,
  UpdateSemesterRequest,
  UpdateStudentEnrollmentRequest,
  UpdateSubjectRequest,
  UpdateUserRequest,
  UsersListQuery,
} from "@slate/contracts";
import { Prisma, type PrismaClient } from "@slate/database";
import { ConflictError, type AcademicsStore } from "../services/academics-service.js";
import type { AuthenticatedUser } from "../types/express.d.ts";

function rethrowConflict(error: unknown, conflictMessage: string): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    throw new ConflictError(conflictMessage);
  }
  throw error;
}

function rethrowNotFoundAsNull<T>(error: unknown): T | null {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
    return null;
  }
  throw error;
}

function toAdminUserDto(row: {
  id: string;
  email: string;
  displayName: string;
  role: "ADMIN" | "TEACHER" | "STUDENT";
  status: "ACTIVE" | "INVITED" | "DISABLED";
  mustChangePassword: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
}): AdminUserDto {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    role: row.role,
    status: row.status,
    mustChangePassword: row.mustChangePassword,
    lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function toCourseDto(row: {
  id: string;
  code: string;
  title: string;
  description: string;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}): CourseDto {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    description: row.description,
    isArchived: row.isArchived,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toSemesterDto(row: {
  id: string;
  courseId: string;
  code: string;
  name: string;
  startsAt: Date | null;
  endsAt: Date | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  course: { code: string; title: string };
}): SemesterDto {
  return {
    id: row.id,
    courseId: row.courseId,
    courseCode: row.course.code,
    courseTitle: row.course.title,
    code: row.code,
    name: row.name,
    startsAt: row.startsAt ? row.startsAt.toISOString() : null,
    endsAt: row.endsAt ? row.endsAt.toISOString() : null,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toSubjectDto(row: {
  id: string;
  semesterId: string;
  code: string;
  title: string;
  description: string;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
  semester: {
    code: string;
    name: string;
    course: { id: string; code: string; title: string };
  };
}): SubjectDto {
  return {
    id: row.id,
    semesterId: row.semesterId,
    semesterCode: row.semester.code,
    semesterName: row.semester.name,
    courseId: row.semester.course.id,
    courseCode: row.semester.course.code,
    courseTitle: row.semester.course.title,
    code: row.code,
    title: row.title,
    description: row.description,
    isArchived: row.isArchived,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toTeacherAssignmentDto(row: {
  id: string;
  teacherId: string;
  subjectId: string;
  createdAt: Date;
  teacher: { email: string; displayName: string };
  subject: {
    code: string;
    title: string;
    semesterId: string;
    semester: {
      code: string;
      name: string;
      course: { id: string; code: string; title: string };
    };
  };
}): TeacherAssignmentDto {
  return {
    id: row.id,
    teacherId: row.teacherId,
    teacherEmail: row.teacher.email,
    teacherDisplayName: row.teacher.displayName,
    subjectId: row.subjectId,
    subjectCode: row.subject.code,
    subjectTitle: row.subject.title,
    semesterId: row.subject.semesterId,
    semesterCode: row.subject.semester.code,
    semesterName: row.subject.semester.name,
    courseId: row.subject.semester.course.id,
    courseCode: row.subject.semester.course.code,
    courseTitle: row.subject.semester.course.title,
    createdAt: row.createdAt.toISOString(),
  };
}

function toStudentEnrollmentDto(row: {
  id: string;
  studentId: string;
  semesterId: string;
  subjectId: string | null;
  status: "ACTIVE" | "DROPPED" | "COMPLETED";
  createdAt: Date;
  updatedAt: Date;
  student: { email: string; displayName: string };
  semester: {
    code: string;
    name: string;
    course: { id: string; code: string; title: string };
  };
  subject: { code: string; title: string } | null;
}): StudentEnrollmentDto {
  return {
    id: row.id,
    studentId: row.studentId,
    studentEmail: row.student.email,
    studentDisplayName: row.student.displayName,
    semesterId: row.semesterId,
    semesterCode: row.semester.code,
    semesterName: row.semester.name,
    courseId: row.semester.course.id,
    courseCode: row.semester.course.code,
    courseTitle: row.semester.course.title,
    subjectId: row.subjectId,
    subjectCode: row.subject?.code ?? null,
    subjectTitle: row.subject?.title ?? null,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const ASSIGNMENT_INCLUDE = {
  teacher: { select: { email: true, displayName: true } },
  subject: {
    include: {
      semester: {
        include: { course: { select: { id: true, code: true, title: true } } },
      },
    },
  },
} as const;

const ENROLLMENT_INCLUDE = {
  student: { select: { email: true, displayName: true } },
  semester: {
    include: { course: { select: { id: true, code: true, title: true } } },
  },
  subject: { select: { code: true, title: true } },
} as const;

export class PrismaAcademicsStore implements AcademicsStore {
  constructor(private readonly prisma: PrismaClient) {}

  async listUsers(query: UsersListQuery): Promise<AdminUserDto[]> {
    const rows = await this.prisma.user.findMany({
      where: {
        ...(query.role ? { role: query.role } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.search
          ? {
              OR: [
                { email: { contains: query.search, mode: "insensitive" } },
                { displayName: { contains: query.search, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: "desc" }],
    });
    return rows.map(toAdminUserDto);
  }

  async findUserSummary(userId: string): Promise<AdminUserDto | null> {
    const row = await this.prisma.user.findUnique({ where: { id: userId } });
    return row ? toAdminUserDto(row) : null;
  }

  async createUser(input: {
    email: string;
    displayName: string;
    role: "ADMIN" | "TEACHER" | "STUDENT";
    status: "ACTIVE" | "INVITED";
    passwordHash: string;
    mustChangePassword: boolean;
  }): Promise<AdminUserDto> {
    try {
      const created = await this.prisma.user.create({ data: input });
      return toAdminUserDto(created);
    } catch (error) {
      rethrowConflict(error, "Duplicate user email.");
    }
  }

  async updateUser(
    userId: string,
    input: UpdateUserRequest,
    revokeSessionsAt: Date | null,
  ): Promise<AdminUserDto | null> {
    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.update({
          where: { id: userId },
          data: {
            ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
            ...(input.role !== undefined ? { role: input.role } : {}),
            ...(input.status !== undefined ? { status: input.status } : {}),
          },
        });
        if (revokeSessionsAt) {
          await tx.session.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: revokeSessionsAt },
          });
        }
        return user;
      });
      return toAdminUserDto(updated);
    } catch (error) {
      return rethrowNotFoundAsNull(error);
    }
  }

  async resetUserPassword(
    userId: string,
    passwordHash: string,
    now: Date,
  ): Promise<AdminUserDto | null> {
    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.update({
          where: { id: userId },
          data: {
            passwordHash,
            mustChangePassword: true,
            passwordChangedAt: now,
          },
        });
        await tx.session.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: now },
        });
        return user;
      });
      return toAdminUserDto(updated);
    } catch (error) {
      return rethrowNotFoundAsNull(error);
    }
  }

  async listCourses(query: CoursesListQuery): Promise<CourseDto[]> {
    const rows = await this.prisma.course.findMany({
      where: query.includeArchived ? {} : { isArchived: false },
      orderBy: [{ code: "asc" }],
    });
    return rows.map(toCourseDto);
  }

  async findCourseById(courseId: string): Promise<CourseDto | null> {
    const row = await this.prisma.course.findUnique({ where: { id: courseId } });
    return row ? toCourseDto(row) : null;
  }

  async createCourse(input: CreateCourseRequest): Promise<CourseDto> {
    try {
      const row = await this.prisma.course.create({ data: input });
      return toCourseDto(row);
    } catch (error) {
      rethrowConflict(error, "Duplicate course code.");
    }
  }

  async updateCourse(courseId: string, input: UpdateCourseRequest): Promise<CourseDto | null> {
    try {
      const row = await this.prisma.course.update({
        where: { id: courseId },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.isArchived !== undefined ? { isArchived: input.isArchived } : {}),
        },
      });
      return toCourseDto(row);
    } catch (error) {
      return rethrowNotFoundAsNull(error);
    }
  }

  async listSemesters(query: SemestersListQuery): Promise<SemesterDto[]> {
    const rows = await this.prisma.semester.findMany({
      where: {
        ...(query.courseId ? { courseId: query.courseId } : {}),
        ...(query.includeInactive ? {} : { isActive: true }),
      },
      include: { course: { select: { code: true, title: true } } },
      orderBy: [{ course: { code: "asc" } }, { code: "asc" }],
    });
    return rows.map(toSemesterDto);
  }

  async findSemesterById(semesterId: string): Promise<SemesterDto | null> {
    const row = await this.prisma.semester.findUnique({
      where: { id: semesterId },
      include: { course: { select: { code: true, title: true } } },
    });
    return row ? toSemesterDto(row) : null;
  }

  async createSemester(input: CreateSemesterRequest): Promise<SemesterDto> {
    try {
      const row = await this.prisma.semester.create({
        data: {
          courseId: input.courseId,
          code: input.code,
          name: input.name,
          startsAt: input.startsAt ? new Date(input.startsAt) : null,
          endsAt: input.endsAt ? new Date(input.endsAt) : null,
          isActive: input.isActive,
        },
        include: { course: { select: { code: true, title: true } } },
      });
      return toSemesterDto(row);
    } catch (error) {
      rethrowConflict(error, "Duplicate semester code in course.");
    }
  }

  async updateSemester(
    semesterId: string,
    input: UpdateSemesterRequest,
  ): Promise<SemesterDto | null> {
    try {
      const row = await this.prisma.semester.update({
        where: { id: semesterId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.startsAt !== undefined
            ? { startsAt: input.startsAt ? new Date(input.startsAt) : null }
            : {}),
          ...(input.endsAt !== undefined
            ? { endsAt: input.endsAt ? new Date(input.endsAt) : null }
            : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
        include: { course: { select: { code: true, title: true } } },
      });
      return toSemesterDto(row);
    } catch (error) {
      return rethrowNotFoundAsNull(error);
    }
  }

  async listSubjects(query: SubjectsListQuery): Promise<SubjectDto[]> {
    const rows = await this.prisma.subject.findMany({
      where: {
        ...(query.semesterId ? { semesterId: query.semesterId } : {}),
        ...(query.courseId ? { semester: { courseId: query.courseId } } : {}),
        ...(query.includeArchived ? {} : { isArchived: false }),
      },
      include: {
        semester: {
          include: { course: { select: { id: true, code: true, title: true } } },
        },
      },
      orderBy: [{ semester: { course: { code: "asc" } } }, { code: "asc" }],
    });
    return rows.map(toSubjectDto);
  }

  async findSubjectById(subjectId: string): Promise<SubjectDto | null> {
    const row = await this.prisma.subject.findUnique({
      where: { id: subjectId },
      include: {
        semester: {
          include: { course: { select: { id: true, code: true, title: true } } },
        },
      },
    });
    return row ? toSubjectDto(row) : null;
  }

  async createSubject(input: CreateSubjectRequest): Promise<SubjectDto> {
    try {
      const row = await this.prisma.subject.create({
        data: input,
        include: {
          semester: {
            include: { course: { select: { id: true, code: true, title: true } } },
          },
        },
      });
      return toSubjectDto(row);
    } catch (error) {
      rethrowConflict(error, "Duplicate subject code in semester.");
    }
  }

  async updateSubject(subjectId: string, input: UpdateSubjectRequest): Promise<SubjectDto | null> {
    try {
      const row = await this.prisma.subject.update({
        where: { id: subjectId },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.isArchived !== undefined ? { isArchived: input.isArchived } : {}),
        },
        include: {
          semester: {
            include: { course: { select: { id: true, code: true, title: true } } },
          },
        },
      });
      return toSubjectDto(row);
    } catch (error) {
      return rethrowNotFoundAsNull(error);
    }
  }

  async listTeacherAssignments(query: AssignmentsListQuery): Promise<TeacherAssignmentDto[]> {
    const rows = await this.prisma.teacherAssignment.findMany({
      where: {
        ...(query.teacherId ? { teacherId: query.teacherId } : {}),
        ...(query.subjectId ? { subjectId: query.subjectId } : {}),
      },
      include: ASSIGNMENT_INCLUDE,
      orderBy: [{ createdAt: "desc" }],
    });
    return rows.map(toTeacherAssignmentDto);
  }

  async createTeacherAssignment(input: {
    teacherId: string;
    subjectId: string;
    assignedById: string;
  }): Promise<TeacherAssignmentDto> {
    try {
      const row = await this.prisma.teacherAssignment.create({
        data: input,
        include: ASSIGNMENT_INCLUDE,
      });
      return toTeacherAssignmentDto(row);
    } catch (error) {
      rethrowConflict(error, "Duplicate teacher assignment.");
    }
  }

  async deleteTeacherAssignment(assignmentId: string): Promise<TeacherAssignmentDto | null> {
    try {
      const row = await this.prisma.teacherAssignment.delete({
        where: { id: assignmentId },
        include: ASSIGNMENT_INCLUDE,
      });
      return toTeacherAssignmentDto(row);
    } catch (error) {
      return rethrowNotFoundAsNull(error);
    }
  }

  async listStudentEnrollments(query: EnrollmentsListQuery): Promise<StudentEnrollmentDto[]> {
    const rows = await this.prisma.studentEnrollment.findMany({
      where: {
        ...(query.studentId ? { studentId: query.studentId } : {}),
        ...(query.semesterId ? { semesterId: query.semesterId } : {}),
        ...(query.subjectId ? { subjectId: query.subjectId } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      include: ENROLLMENT_INCLUDE,
      orderBy: [{ createdAt: "desc" }],
    });
    return rows.map(toStudentEnrollmentDto);
  }

  async createStudentEnrollment(input: {
    studentId: string;
    semesterId: string;
    subjectId: string | null;
    status: "ACTIVE" | "DROPPED" | "COMPLETED";
    enrolledById: string;
  }): Promise<StudentEnrollmentDto> {
    try {
      const row = await this.prisma.studentEnrollment.create({
        data: input,
        include: ENROLLMENT_INCLUDE,
      });
      return toStudentEnrollmentDto(row);
    } catch (error) {
      rethrowConflict(error, "Duplicate student enrollment.");
    }
  }

  async updateStudentEnrollment(
    enrollmentId: string,
    input: UpdateStudentEnrollmentRequest,
  ): Promise<StudentEnrollmentDto | null> {
    try {
      const row = await this.prisma.studentEnrollment.update({
        where: { id: enrollmentId },
        data: { status: input.status },
        include: ENROLLMENT_INCLUDE,
      });
      return toStudentEnrollmentDto(row);
    } catch (error) {
      return rethrowNotFoundAsNull(error);
    }
  }

  async deleteStudentEnrollment(enrollmentId: string): Promise<StudentEnrollmentDto | null> {
    try {
      const row = await this.prisma.studentEnrollment.delete({
        where: { id: enrollmentId },
        include: ENROLLMENT_INCLUDE,
      });
      return toStudentEnrollmentDto(row);
    } catch (error) {
      return rethrowNotFoundAsNull(error);
    }
  }

  async listScopedSubjectsForUser(actor: AuthenticatedUser): Promise<ScopedSubjectDto[]> {
    const activeBaseWhere = {
      isArchived: false,
      semester: {
        isActive: true,
        course: { isArchived: false },
      },
    };

    const rows = await this.prisma.subject.findMany({
      where:
        actor.role === "ADMIN"
          ? activeBaseWhere
          : actor.role === "TEACHER"
            ? {
                ...activeBaseWhere,
                teacherAssignments: {
                  some: { teacherId: actor.id },
                },
              }
            : {
                ...activeBaseWhere,
                OR: [
                  {
                    enrollments: {
                      some: { studentId: actor.id, status: "ACTIVE" },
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
              },
      include: {
        semester: {
          include: { course: { select: { id: true, code: true, title: true } } },
        },
      },
      orderBy: [{ semester: { course: { code: "asc" } } }, { code: "asc" }],
    });

    return rows.map((row) => ({
      subjectId: row.id,
      subjectCode: row.code,
      subjectTitle: row.title,
      subjectDescription: row.description,
      semesterId: row.semesterId,
      semesterCode: row.semester.code,
      semesterName: row.semester.name,
      courseId: row.semester.course.id,
      courseCode: row.semester.course.code,
      courseTitle: row.semester.course.title,
    }));
  }
}
