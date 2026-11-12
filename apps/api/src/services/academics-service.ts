import type {
  AdminUserDto,
  AssignmentsListQuery,
  CourseDto,
  CoursesListQuery,
  CreateCourseRequest,
  CreateSemesterRequest,
  CreateStudentEnrollmentRequest,
  CreateSubjectRequest,
  CreateTeacherAssignmentRequest,
  CreateUserRequest,
  EnrollmentsListQuery,
  ResetUserPasswordRequest,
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
import { hashPassword } from "../lib/crypto.js";
import { AppError } from "../lib/errors.js";
import type { AuthenticatedUser } from "../types/express.d.ts";
import type { AuditService } from "./audit-service.js";
import type { RequestClientMeta } from "./auth-service.js";

export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConflictError";
  }
}

export interface AcademicsStore {
  listUsers(query: UsersListQuery): Promise<AdminUserDto[]>;
  findUserSummary(userId: string): Promise<AdminUserDto | null>;
  createUser(input: {
    email: string;
    displayName: string;
    role: "ADMIN" | "TEACHER" | "STUDENT";
    status: "ACTIVE" | "INVITED";
    passwordHash: string;
    mustChangePassword: boolean;
  }): Promise<AdminUserDto>;
  updateUser(
    userId: string,
    input: UpdateUserRequest,
    revokeSessionsAt: Date | null,
  ): Promise<AdminUserDto | null>;
  resetUserPassword(userId: string, passwordHash: string, now: Date): Promise<AdminUserDto | null>;

  listCourses(query: CoursesListQuery): Promise<CourseDto[]>;
  findCourseById(courseId: string): Promise<CourseDto | null>;
  createCourse(input: CreateCourseRequest): Promise<CourseDto>;
  updateCourse(courseId: string, input: UpdateCourseRequest): Promise<CourseDto | null>;

  listSemesters(query: SemestersListQuery): Promise<SemesterDto[]>;
  findSemesterById(semesterId: string): Promise<SemesterDto | null>;
  createSemester(input: CreateSemesterRequest): Promise<SemesterDto>;
  updateSemester(semesterId: string, input: UpdateSemesterRequest): Promise<SemesterDto | null>;

  listSubjects(query: SubjectsListQuery): Promise<SubjectDto[]>;
  findSubjectById(subjectId: string): Promise<SubjectDto | null>;
  createSubject(input: CreateSubjectRequest): Promise<SubjectDto>;
  updateSubject(subjectId: string, input: UpdateSubjectRequest): Promise<SubjectDto | null>;

  listTeacherAssignments(query: AssignmentsListQuery): Promise<TeacherAssignmentDto[]>;
  createTeacherAssignment(input: {
    teacherId: string;
    subjectId: string;
    assignedById: string;
  }): Promise<TeacherAssignmentDto>;
  deleteTeacherAssignment(assignmentId: string): Promise<TeacherAssignmentDto | null>;

  listStudentEnrollments(query: EnrollmentsListQuery): Promise<StudentEnrollmentDto[]>;
  createStudentEnrollment(input: {
    studentId: string;
    semesterId: string;
    subjectId: string | null;
    status: "ACTIVE" | "DROPPED" | "COMPLETED";
    enrolledById: string;
  }): Promise<StudentEnrollmentDto>;
  updateStudentEnrollment(
    enrollmentId: string,
    input: UpdateStudentEnrollmentRequest,
  ): Promise<StudentEnrollmentDto | null>;
  deleteStudentEnrollment(enrollmentId: string): Promise<StudentEnrollmentDto | null>;

  listScopedSubjectsForUser(actor: AuthenticatedUser): Promise<ScopedSubjectDto[]>;
}

function mapConflict<T>(fn: () => Promise<T>, message: string): Promise<T> {
  return fn().catch((error: unknown) => {
    if (error instanceof ConflictError) {
      throw new AppError({
        statusCode: 409,
        code: "CONFLICT",
        message,
      });
    }
    throw error;
  });
}

function assertExists<T>(value: T | null, message: string): T {
  if (!value) {
    throw new AppError({
      statusCode: 404,
      code: "NOT_FOUND",
      message,
    });
  }
  return value;
}

export class AcademicsService {
  constructor(
    private readonly store: AcademicsStore,
    private readonly auditService: AuditService,
  ) {}

  async listUsers(query: UsersListQuery): Promise<AdminUserDto[]> {
    return this.store.listUsers(query);
  }

  async createUser(
    actor: AuthenticatedUser,
    input: CreateUserRequest,
    meta: RequestClientMeta,
  ): Promise<AdminUserDto> {
    const passwordHash = await hashPassword(input.temporaryPassword);
    const created = await mapConflict(
      () =>
        this.store.createUser({
          email: input.email,
          displayName: input.displayName,
          role: input.role,
          status: input.status,
          passwordHash,
          mustChangePassword: true,
        }),
      "An account with that email address already exists.",
    );

    await this.auditService.record({
      actorUserId: actor.id,
      action: "USER_CREATED",
      resourceType: "user",
      resourceId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        role: created.role,
        status: created.status,
      },
    });

    return created;
  }

  async updateUser(
    actor: AuthenticatedUser,
    userId: string,
    input: UpdateUserRequest,
    meta: RequestClientMeta,
  ): Promise<AdminUserDto> {
    if (actor.id === userId && input.status === "DISABLED") {
      throw new AppError({
        statusCode: 422,
        code: "UNPROCESSABLE_ENTITY",
        message: "Administrators cannot disable their own account.",
      });
    }
    if (actor.id === userId && input.role && input.role !== "ADMIN") {
      throw new AppError({
        statusCode: 422,
        code: "UNPROCESSABLE_ENTITY",
        message: "Administrators cannot remove their own ADMIN role.",
      });
    }

    const now = new Date();
    const updated = assertExists(
      await this.store.updateUser(userId, input, input.status === "DISABLED" ? now : null),
      "User account not found.",
    );

    await this.auditService.record({
      actorUserId: actor.id,
      action: "USER_UPDATED",
      resourceType: "user",
      resourceId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        role: updated.role,
        status: updated.status,
      },
    });

    return updated;
  }

  async resetUserPassword(
    actor: AuthenticatedUser,
    userId: string,
    input: ResetUserPasswordRequest,
    meta: RequestClientMeta,
  ): Promise<AdminUserDto> {
    const passwordHash = await hashPassword(input.temporaryPassword);
    const updated = assertExists(
      await this.store.resetUserPassword(userId, passwordHash, new Date()),
      "User account not found.",
    );

    await this.auditService.record({
      actorUserId: actor.id,
      action: "USER_PASSWORD_RESET",
      resourceType: "user",
      resourceId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        mustChangePassword: true,
      },
    });

    return updated;
  }

  async listCourses(query: CoursesListQuery): Promise<CourseDto[]> {
    return this.store.listCourses(query);
  }

  async createCourse(
    actor: AuthenticatedUser,
    input: CreateCourseRequest,
    meta: RequestClientMeta,
  ): Promise<CourseDto> {
    const course = await mapConflict(
      () => this.store.createCourse(input),
      "A course with that code already exists.",
    );

    await this.auditService.record({
      actorUserId: actor.id,
      action: "COURSE_CREATED",
      resourceType: "course",
      resourceId: course.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { code: course.code },
    });

    return course;
  }

  async updateCourse(
    actor: AuthenticatedUser,
    courseId: string,
    input: UpdateCourseRequest,
    meta: RequestClientMeta,
  ): Promise<CourseDto> {
    const updated = assertExists(
      await this.store.updateCourse(courseId, input),
      "Course not found.",
    );

    await this.auditService.record({
      actorUserId: actor.id,
      action: "COURSE_UPDATED",
      resourceType: "course",
      resourceId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { code: updated.code, isArchived: updated.isArchived },
    });

    return updated;
  }

  async listSemesters(query: SemestersListQuery): Promise<SemesterDto[]> {
    return this.store.listSemesters(query);
  }

  async createSemester(
    actor: AuthenticatedUser,
    input: CreateSemesterRequest,
    meta: RequestClientMeta,
  ): Promise<SemesterDto> {
    assertExists(await this.store.findCourseById(input.courseId), "Course not found.");
    const semester = await mapConflict(
      () => this.store.createSemester(input),
      "A semester with that code already exists in this course.",
    );

    await this.auditService.record({
      actorUserId: actor.id,
      action: "SEMESTER_CREATED",
      resourceType: "semester",
      resourceId: semester.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { courseId: semester.courseId, code: semester.code },
    });

    return semester;
  }

  async updateSemester(
    actor: AuthenticatedUser,
    semesterId: string,
    input: UpdateSemesterRequest,
    meta: RequestClientMeta,
  ): Promise<SemesterDto> {
    const existing = assertExists(
      await this.store.findSemesterById(semesterId),
      "Semester not found.",
    );
    const nextStarts = input.startsAt !== undefined ? input.startsAt : existing.startsAt;
    const nextEnds = input.endsAt !== undefined ? input.endsAt : existing.endsAt;
    if (nextStarts && nextEnds && new Date(nextEnds).getTime() <= new Date(nextStarts).getTime()) {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Semester end date must be after start date.",
        fields: { endsAt: "End date must be after start date." },
      });
    }

    const updated = assertExists(
      await this.store.updateSemester(semesterId, input),
      "Semester not found.",
    );

    await this.auditService.record({
      actorUserId: actor.id,
      action: "SEMESTER_UPDATED",
      resourceType: "semester",
      resourceId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { code: updated.code, isActive: updated.isActive },
    });

    return updated;
  }

  async listSubjects(query: SubjectsListQuery): Promise<SubjectDto[]> {
    return this.store.listSubjects(query);
  }

  async createSubject(
    actor: AuthenticatedUser,
    input: CreateSubjectRequest,
    meta: RequestClientMeta,
  ): Promise<SubjectDto> {
    assertExists(await this.store.findSemesterById(input.semesterId), "Semester not found.");
    const subject = await mapConflict(
      () => this.store.createSubject(input),
      "A subject with that code already exists in this semester.",
    );

    await this.auditService.record({
      actorUserId: actor.id,
      action: "SUBJECT_CREATED",
      resourceType: "subject",
      resourceId: subject.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { semesterId: subject.semesterId, code: subject.code },
    });

    return subject;
  }

  async updateSubject(
    actor: AuthenticatedUser,
    subjectId: string,
    input: UpdateSubjectRequest,
    meta: RequestClientMeta,
  ): Promise<SubjectDto> {
    const updated = assertExists(
      await this.store.updateSubject(subjectId, input),
      "Subject not found.",
    );

    await this.auditService.record({
      actorUserId: actor.id,
      action: "SUBJECT_UPDATED",
      resourceType: "subject",
      resourceId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { code: updated.code, isArchived: updated.isArchived },
    });

    return updated;
  }

  async listTeacherAssignments(query: AssignmentsListQuery): Promise<TeacherAssignmentDto[]> {
    return this.store.listTeacherAssignments(query);
  }

  async assignTeacher(
    actor: AuthenticatedUser,
    teacherId: string,
    input: CreateTeacherAssignmentRequest,
    meta: RequestClientMeta,
  ): Promise<TeacherAssignmentDto> {
    const teacher = assertExists(
      await this.store.findUserSummary(teacherId),
      "Teacher user not found.",
    );
    if (teacher.role !== "TEACHER") {
      throw new AppError({
        statusCode: 422,
        code: "UNPROCESSABLE_ENTITY",
        message: "Only users with the TEACHER role can be assigned to subjects.",
      });
    }
    assertExists(await this.store.findSubjectById(input.subjectId), "Subject not found.");

    const assignment = await mapConflict(
      () =>
        this.store.createTeacherAssignment({
          teacherId,
          subjectId: input.subjectId,
          assignedById: actor.id,
        }),
      "Teacher is already assigned to this subject.",
    );

    await this.auditService.record({
      actorUserId: actor.id,
      action: "TEACHER_ASSIGNED",
      resourceType: "teacher_assignment",
      resourceId: assignment.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { teacherId, subjectId: input.subjectId },
    });

    return assignment;
  }

  async unassignTeacher(
    actor: AuthenticatedUser,
    assignmentId: string,
    meta: RequestClientMeta,
  ): Promise<void> {
    const removed = assertExists(
      await this.store.deleteTeacherAssignment(assignmentId),
      "Teacher assignment not found.",
    );

    await this.auditService.record({
      actorUserId: actor.id,
      action: "TEACHER_UNASSIGNED",
      resourceType: "teacher_assignment",
      resourceId: removed.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { teacherId: removed.teacherId, subjectId: removed.subjectId },
    });
  }

  async listStudentEnrollments(query: EnrollmentsListQuery): Promise<StudentEnrollmentDto[]> {
    return this.store.listStudentEnrollments(query);
  }

  async enrollStudent(
    actor: AuthenticatedUser,
    studentId: string,
    input: CreateStudentEnrollmentRequest,
    meta: RequestClientMeta,
  ): Promise<StudentEnrollmentDto> {
    const student = assertExists(
      await this.store.findUserSummary(studentId),
      "Student user not found.",
    );
    if (student.role !== "STUDENT") {
      throw new AppError({
        statusCode: 422,
        code: "UNPROCESSABLE_ENTITY",
        message: "Only users with the STUDENT role can be enrolled.",
      });
    }

    assertExists(await this.store.findSemesterById(input.semesterId), "Semester not found.");
    const subjectId = input.subjectId ?? null;
    if (subjectId) {
      const subject = assertExists(
        await this.store.findSubjectById(subjectId),
        "Subject not found.",
      );
      if (subject.semesterId !== input.semesterId) {
        throw new AppError({
          statusCode: 422,
          code: "UNPROCESSABLE_ENTITY",
          message: "Subject does not belong to the specified semester.",
        });
      }
    }

    const enrollment = await mapConflict(
      () =>
        this.store.createStudentEnrollment({
          studentId,
          semesterId: input.semesterId,
          subjectId,
          status: input.status,
          enrolledById: actor.id,
        }),
      "Student already has an enrollment for that scope.",
    );

    await this.auditService.record({
      actorUserId: actor.id,
      action: "STUDENT_ENROLLED",
      resourceType: "student_enrollment",
      resourceId: enrollment.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        studentId,
        semesterId: input.semesterId,
        subjectId,
        status: enrollment.status,
      },
    });

    return enrollment;
  }

  async updateStudentEnrollment(
    actor: AuthenticatedUser,
    enrollmentId: string,
    input: UpdateStudentEnrollmentRequest,
    meta: RequestClientMeta,
  ): Promise<StudentEnrollmentDto> {
    const updated = assertExists(
      await this.store.updateStudentEnrollment(enrollmentId, input),
      "Enrollment not found.",
    );

    await this.auditService.record({
      actorUserId: actor.id,
      action: "STUDENT_ENROLLMENT_UPDATED",
      resourceType: "student_enrollment",
      resourceId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { status: updated.status },
    });

    return updated;
  }

  async removeStudentEnrollment(
    actor: AuthenticatedUser,
    enrollmentId: string,
    meta: RequestClientMeta,
  ): Promise<void> {
    const removed = assertExists(
      await this.store.deleteStudentEnrollment(enrollmentId),
      "Enrollment not found.",
    );

    await this.auditService.record({
      actorUserId: actor.id,
      action: "STUDENT_UNENROLLED",
      resourceType: "student_enrollment",
      resourceId: removed.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        studentId: removed.studentId,
        semesterId: removed.semesterId,
        subjectId: removed.subjectId,
      },
    });
  }

  async getMySubjects(actor: AuthenticatedUser): Promise<ScopedSubjectDto[]> {
    return this.store.listScopedSubjectsForUser(actor);
  }
}
