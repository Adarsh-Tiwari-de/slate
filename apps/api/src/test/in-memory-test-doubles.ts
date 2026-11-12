import crypto from "node:crypto";
import { PassThrough, type Readable } from "node:stream";
import {
  OUTBOX_EVENT_PROCESSING_REQUESTED,
  type AdminJobSummaryDto,
  type AdminJobsListQuery,
  type AdminUserDto,
  type AssignmentsListQuery,
  type AuditEventsListData,
  type AuditEventsQuery,
  type AudioLanguageHint,
  type CourseDto,
  type CoursesListQuery,
  type CreateCourseRequest,
  type CreateSemesterRequest,
  type CreateSubjectRequest,
  type EnrollmentsListQuery,
  type LectureAssetDto,
  type LectureProcessingJobPayload,
  type LectureProcessingStatus,
  type LecturesListQuery,
  type LectureSummaryDto,
  type ProcessingProgressEvent,
  type ProcessingRunDto,
  type ProcessingTriggerType,
  type ScopedSubjectDto,
  type SemesterDto,
  type SemestersListQuery,
  type StudentEnrollmentDto,
  type SubjectDto,
  type SubjectsListQuery,
  type TeacherAssignmentDto,
  type UpdateCourseRequest,
  type UpdateSemesterRequest,
  type UpdateStudentEnrollmentRequest,
  type UpdateSubjectRequest,
  type UpdateUserRequest,
  type UsersListQuery,
} from "@slate/contracts";
import { StorageError, type StorageAdapter, type StoredObjectMeta } from "@slate/storage";
import type { AudioInspectionResult, AudioInspector } from "../lib/audio-inspection.js";
import { AppError } from "../lib/errors.js";
import type { ProcessingQueueClient } from "../lib/processing-queue.js";
import { ConflictError, type AcademicsStore } from "../services/academics-service.js";
import type { AuditStore, RecordAuditEventInput } from "../services/audit-service.js";
import type {
  AuthStore,
  CreateSessionInput,
  StoredSessionWithUser,
  StoredUserRecord,
} from "../services/auth-service.js";
import type { HealthProbe, ProbeResult } from "../services/health-service.js";
import type {
  LecturesStore,
  StoredLectureAccessRecord,
  StoredUploadSessionRecord,
  SubjectScopeLookup,
} from "../services/lectures-service.js";
import type {
  LectureProcessingScopeRecord,
  ProcessingStore,
} from "../services/processing-service.js";
import type { AuthenticatedUser } from "../types/express.d.ts";

export class TestAuthStore implements AuthStore {
  public readonly users = new Map<string, StoredUserRecord>();
  public readonly sessions = new Map<
    string,
    {
      id: string;
      tokenHash: string;
      csrfTokenHash: string;
      userId: string;
      expiresAt: Date;
      idleExpiresAt: Date;
      lastActivityAt: Date;
      revokedAt: Date | null;
    }
  >();

  seedUser(user: StoredUserRecord): void {
    this.users.set(user.id, { ...user });
  }

  async findUserByEmail(email: string): Promise<StoredUserRecord | null> {
    const normalized = email.trim().toLowerCase();
    for (const user of this.users.values()) {
      if (user.email === normalized) {
        return { ...user };
      }
    }
    return null;
  }

  async findUserById(userId: string): Promise<StoredUserRecord | null> {
    const user = this.users.get(userId);
    return user ? { ...user } : null;
  }

  async createSessionAndMarkLogin(params: {
    session: CreateSessionInput;
    loginAt: Date;
    activateInvited: boolean;
  }): Promise<StoredUserRecord> {
    const user = this.users.get(params.session.userId);
    if (!user) {
      throw new Error("User not found");
    }
    const updated: StoredUserRecord = {
      ...user,
      lastLoginAt: params.loginAt,
      status: params.activateInvited ? "ACTIVE" : user.status,
    };
    this.users.set(user.id, updated);
    this.sessions.set(params.session.id, {
      id: params.session.id,
      tokenHash: params.session.tokenHash,
      csrfTokenHash: params.session.csrfTokenHash,
      userId: params.session.userId,
      expiresAt: params.session.expiresAt,
      idleExpiresAt: params.session.idleExpiresAt,
      lastActivityAt: params.loginAt,
      revokedAt: null,
    });
    return { ...updated };
  }

  async findSessionByTokenHash(tokenHash: string): Promise<StoredSessionWithUser | null> {
    for (const session of this.sessions.values()) {
      if (session.tokenHash === tokenHash) {
        const user = this.users.get(session.userId);
        if (!user) return null;
        return {
          sessionId: session.id,
          tokenHash: session.tokenHash,
          csrfTokenHash: session.csrfTokenHash,
          expiresAt: session.expiresAt,
          idleExpiresAt: session.idleExpiresAt,
          lastActivityAt: session.lastActivityAt,
          revokedAt: session.revokedAt,
          user: { ...user },
        };
      }
    }
    return null;
  }

  async touchSessionIdleExpiry(
    sessionId: string,
    lastActivityAt: Date,
    idleExpiresAt: Date,
  ): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (session) {
      session.lastActivityAt = lastActivityAt;
      session.idleExpiresAt = idleExpiresAt;
    }
  }

  async revokeSessionById(sessionId: string, revokedAt: Date): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (session) {
      session.revokedAt = revokedAt;
    }
  }

  async rotatePasswordAndSessions(params: {
    userId: string;
    newPasswordHash: string;
    changedAt: Date;
    newSession: CreateSessionInput;
  }): Promise<StoredUserRecord> {
    const user = this.users.get(params.userId);
    if (!user) {
      throw new Error("User not found");
    }

    for (const session of this.sessions.values()) {
      if (session.userId === params.userId && session.revokedAt === null) {
        session.revokedAt = params.changedAt;
      }
    }

    const updated: StoredUserRecord = {
      ...user,
      passwordHash: params.newPasswordHash,
      mustChangePassword: false,
      status: "ACTIVE",
    };
    this.users.set(user.id, updated);

    this.sessions.set(params.newSession.id, {
      id: params.newSession.id,
      tokenHash: params.newSession.tokenHash,
      csrfTokenHash: params.newSession.csrfTokenHash,
      userId: params.newSession.userId,
      expiresAt: params.newSession.expiresAt,
      idleExpiresAt: params.newSession.idleExpiresAt,
      lastActivityAt: params.changedAt,
      revokedAt: null,
    });

    return { ...updated };
  }
}

export class TestAuditStore implements AuditStore {
  public readonly events: Array<RecordAuditEventInput & { id: string; occurredAt: Date }> = [];

  async append(input: RecordAuditEventInput): Promise<void> {
    this.events.unshift({
      id: crypto.randomUUID(),
      occurredAt: new Date(),
      ...input,
    });
  }

  async list(query: AuditEventsQuery): Promise<AuditEventsListData> {
    const filtered = this.events.filter((ev) => {
      if (query.action && ev.action !== query.action) return false;
      if (query.resourceType && ev.resourceType !== query.resourceType) return false;
      if (query.actorUserId && ev.actorUserId !== query.actorUserId) return false;
      return true;
    });

    const page = filtered.slice(0, query.limit);
    const nextCursor = filtered.length > query.limit ? (page[page.length - 1]?.id ?? null) : null;

    return {
      items: page.map((ev) => ({
        id: ev.id,
        actorUserId: ev.actorUserId,
        actorEmail: null,
        actorDisplayName: null,
        action: ev.action,
        resourceType: ev.resourceType,
        resourceId: ev.resourceId ?? null,
        occurredAt: ev.occurredAt.toISOString(),
        requestId: ev.requestId ?? null,
        metadata: ev.metadata ?? {},
      })),
      nextCursor,
    };
  }
}

export class TestHealthProbe implements HealthProbe {
  public postgresOk = true;
  public redisOk = true;

  async checkPostgres(): Promise<ProbeResult> {
    return this.postgresOk
      ? { status: "healthy", latencyMs: 1 }
      : { status: "unhealthy", latencyMs: null };
  }

  async checkRedis(): Promise<ProbeResult> {
    return this.redisOk
      ? { status: "healthy", latencyMs: 1 }
      : { status: "unhealthy", latencyMs: null };
  }
}

export class TestAcademicsStore implements AcademicsStore {
  private readonly userCreatedAt = new Map<string, Date>();
  public readonly courses = new Map<
    string,
    {
      id: string;
      code: string;
      title: string;
      description: string;
      isArchived: boolean;
      createdAt: Date;
      updatedAt: Date;
    }
  >();
  public readonly semesters = new Map<
    string,
    {
      id: string;
      courseId: string;
      code: string;
      name: string;
      startsAt: Date | null;
      endsAt: Date | null;
      isActive: boolean;
      createdAt: Date;
      updatedAt: Date;
    }
  >();
  public readonly subjects = new Map<
    string,
    {
      id: string;
      semesterId: string;
      code: string;
      title: string;
      description: string;
      isArchived: boolean;
      createdAt: Date;
      updatedAt: Date;
    }
  >();
  public readonly assignments = new Map<
    string,
    {
      id: string;
      teacherId: string;
      subjectId: string;
      assignedById: string;
      createdAt: Date;
    }
  >();
  public readonly enrollments = new Map<
    string,
    {
      id: string;
      studentId: string;
      semesterId: string;
      subjectId: string | null;
      status: "ACTIVE" | "DROPPED" | "COMPLETED";
      enrolledById: string;
      createdAt: Date;
      updatedAt: Date;
    }
  >();

  constructor(private readonly authStore: TestAuthStore) {}

  private userDto(user: StoredUserRecord): AdminUserDto {
    const createdAt = this.userCreatedAt.get(user.id) ?? new Date(0);
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      status: user.status,
      mustChangePassword: user.mustChangePassword,
      lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
      createdAt: createdAt.toISOString(),
    };
  }

  async listUsers(query: UsersListQuery): Promise<AdminUserDto[]> {
    const search = query.search?.toLowerCase();
    return [...this.authStore.users.values()]
      .filter(
        (u) =>
          (!query.role || u.role === query.role) && (!query.status || u.status === query.status),
      )
      .filter(
        (u) =>
          !search ||
          u.email.toLowerCase().includes(search) ||
          u.displayName.toLowerCase().includes(search),
      )
      .map((u) => this.userDto(u));
  }

  async findUserSummary(userId: string): Promise<AdminUserDto | null> {
    const user = this.authStore.users.get(userId);
    return user ? this.userDto(user) : null;
  }

  async createUser(input: {
    email: string;
    displayName: string;
    role: "ADMIN" | "TEACHER" | "STUDENT";
    status: "ACTIVE" | "INVITED";
    passwordHash: string;
    mustChangePassword: boolean;
  }): Promise<AdminUserDto> {
    for (const existing of this.authStore.users.values()) {
      if (existing.email === input.email) {
        throw new ConflictError("Duplicate email.");
      }
    }
    const id = crypto.randomUUID();
    const record: StoredUserRecord = {
      id,
      email: input.email,
      displayName: input.displayName,
      passwordHash: input.passwordHash,
      role: input.role,
      status: input.status,
      mustChangePassword: input.mustChangePassword,
      lastLoginAt: null,
    };
    this.authStore.seedUser(record);
    this.userCreatedAt.set(id, new Date());
    return this.userDto(record);
  }

  async updateUser(
    userId: string,
    input: UpdateUserRequest,
    revokeSessionsAt: Date | null,
  ): Promise<AdminUserDto | null> {
    const existing = this.authStore.users.get(userId);
    if (!existing) return null;
    const updated: StoredUserRecord = {
      ...existing,
      displayName: input.displayName ?? existing.displayName,
      role: input.role ?? existing.role,
      status: input.status ?? existing.status,
    };
    this.authStore.users.set(userId, updated);
    if (revokeSessionsAt) {
      for (const s of this.authStore.sessions.values()) {
        if (s.userId === userId && s.revokedAt === null) {
          s.revokedAt = revokeSessionsAt;
        }
      }
    }
    return this.userDto(updated);
  }

  async resetUserPassword(
    userId: string,
    passwordHash: string,
    now: Date,
  ): Promise<AdminUserDto | null> {
    const existing = this.authStore.users.get(userId);
    if (!existing) return null;
    const updated: StoredUserRecord = {
      ...existing,
      passwordHash,
      mustChangePassword: true,
    };
    this.authStore.users.set(userId, updated);
    for (const s of this.authStore.sessions.values()) {
      if (s.userId === userId && s.revokedAt === null) {
        s.revokedAt = now;
      }
    }
    return this.userDto(updated);
  }

  async listCourses(query: CoursesListQuery): Promise<CourseDto[]> {
    return [...this.courses.values()]
      .filter((c) => query.includeArchived || !c.isArchived)
      .map((c) => ({
        ...c,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      }));
  }

  async findCourseById(courseId: string): Promise<CourseDto | null> {
    const c = this.courses.get(courseId);
    return c
      ? { ...c, createdAt: c.createdAt.toISOString(), updatedAt: c.updatedAt.toISOString() }
      : null;
  }

  async createCourse(input: CreateCourseRequest): Promise<CourseDto> {
    for (const existing of this.courses.values()) {
      if (existing.code === input.code) throw new ConflictError("Duplicate course code.");
    }
    const now = new Date();
    const record = {
      id: crypto.randomUUID(),
      code: input.code,
      title: input.title,
      description: input.description,
      isArchived: false,
      createdAt: now,
      updatedAt: now,
    };
    this.courses.set(record.id, record);
    return { ...record, createdAt: now.toISOString(), updatedAt: now.toISOString() };
  }

  async updateCourse(courseId: string, input: UpdateCourseRequest): Promise<CourseDto | null> {
    const existing = this.courses.get(courseId);
    if (!existing) return null;
    const updated = {
      ...existing,
      title: input.title ?? existing.title,
      description: input.description ?? existing.description,
      isArchived: input.isArchived ?? existing.isArchived,
      updatedAt: new Date(),
    };
    this.courses.set(courseId, updated);
    return {
      ...updated,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  private toSemesterDto(s: {
    id: string;
    courseId: string;
    code: string;
    name: string;
    startsAt: Date | null;
    endsAt: Date | null;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  }): SemesterDto {
    const course = this.courses.get(s.courseId)!;
    return {
      id: s.id,
      courseId: s.courseId,
      courseCode: course.code,
      courseTitle: course.title,
      code: s.code,
      name: s.name,
      startsAt: s.startsAt ? s.startsAt.toISOString() : null,
      endsAt: s.endsAt ? s.endsAt.toISOString() : null,
      isActive: s.isActive,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    };
  }

  async listSemesters(query: SemestersListQuery): Promise<SemesterDto[]> {
    return [...this.semesters.values()]
      .filter(
        (s) =>
          (!query.courseId || s.courseId === query.courseId) &&
          (query.includeInactive || s.isActive),
      )
      .map((s) => this.toSemesterDto(s));
  }

  async findSemesterById(semesterId: string): Promise<SemesterDto | null> {
    const s = this.semesters.get(semesterId);
    return s ? this.toSemesterDto(s) : null;
  }

  async createSemester(input: CreateSemesterRequest): Promise<SemesterDto> {
    for (const existing of this.semesters.values()) {
      if (existing.courseId === input.courseId && existing.code === input.code) {
        throw new ConflictError("Duplicate semester.");
      }
    }
    const now = new Date();
    const record = {
      id: crypto.randomUUID(),
      courseId: input.courseId,
      code: input.code,
      name: input.name,
      startsAt: input.startsAt ? new Date(input.startsAt) : null,
      endsAt: input.endsAt ? new Date(input.endsAt) : null,
      isActive: input.isActive,
      createdAt: now,
      updatedAt: now,
    };
    this.semesters.set(record.id, record);
    return this.toSemesterDto(record);
  }

  async updateSemester(
    semesterId: string,
    input: UpdateSemesterRequest,
  ): Promise<SemesterDto | null> {
    const existing = this.semesters.get(semesterId);
    if (!existing) return null;
    const updated = {
      ...existing,
      name: input.name ?? existing.name,
      startsAt:
        input.startsAt !== undefined
          ? input.startsAt
            ? new Date(input.startsAt)
            : null
          : existing.startsAt,
      endsAt:
        input.endsAt !== undefined
          ? input.endsAt
            ? new Date(input.endsAt)
            : null
          : existing.endsAt,
      isActive: input.isActive ?? existing.isActive,
      updatedAt: new Date(),
    };
    this.semesters.set(semesterId, updated);
    return this.toSemesterDto(updated);
  }

  private toSubjectDto(subj: {
    id: string;
    semesterId: string;
    code: string;
    title: string;
    description: string;
    isArchived: boolean;
    createdAt: Date;
    updatedAt: Date;
  }): SubjectDto {
    const sem = this.semesters.get(subj.semesterId)!;
    const course = this.courses.get(sem.courseId)!;
    return {
      ...subj,
      semesterCode: sem.code,
      semesterName: sem.name,
      courseId: course.id,
      courseCode: course.code,
      courseTitle: course.title,
      createdAt: subj.createdAt.toISOString(),
      updatedAt: subj.updatedAt.toISOString(),
    };
  }

  async listSubjects(query: SubjectsListQuery): Promise<SubjectDto[]> {
    return [...this.subjects.values()]
      .filter((s) => {
        if (!query.includeArchived && s.isArchived) return false;
        if (query.semesterId && s.semesterId !== query.semesterId) return false;
        if (query.courseId) {
          const sem = this.semesters.get(s.semesterId);
          if (!sem || sem.courseId !== query.courseId) return false;
        }
        return true;
      })
      .map((s) => this.toSubjectDto(s));
  }

  async findSubjectById(subjectId: string): Promise<SubjectDto | null> {
    const subj = this.subjects.get(subjectId);
    return subj ? this.toSubjectDto(subj) : null;
  }

  async createSubject(input: CreateSubjectRequest): Promise<SubjectDto> {
    for (const existing of this.subjects.values()) {
      if (existing.semesterId === input.semesterId && existing.code === input.code) {
        throw new ConflictError("Duplicate subject.");
      }
    }
    const now = new Date();
    const record = {
      id: crypto.randomUUID(),
      semesterId: input.semesterId,
      code: input.code,
      title: input.title,
      description: input.description,
      isArchived: false,
      createdAt: now,
      updatedAt: now,
    };
    this.subjects.set(record.id, record);
    return this.toSubjectDto(record);
  }

  async updateSubject(subjectId: string, input: UpdateSubjectRequest): Promise<SubjectDto | null> {
    const existing = this.subjects.get(subjectId);
    if (!existing) return null;
    const updated = {
      ...existing,
      title: input.title ?? existing.title,
      description: input.description ?? existing.description,
      isArchived: input.isArchived ?? existing.isArchived,
      updatedAt: new Date(),
    };
    this.subjects.set(subjectId, updated);
    return this.toSubjectDto(updated);
  }

  private toAssignmentDto(a: {
    id: string;
    teacherId: string;
    subjectId: string;
    createdAt: Date;
  }): TeacherAssignmentDto {
    const teacher = this.authStore.users.get(a.teacherId)!;
    const subj = this.subjects.get(a.subjectId)!;
    const sem = this.semesters.get(subj.semesterId)!;
    const course = this.courses.get(sem.courseId)!;
    return {
      id: a.id,
      teacherId: a.teacherId,
      teacherEmail: teacher.email,
      teacherDisplayName: teacher.displayName,
      subjectId: a.subjectId,
      subjectCode: subj.code,
      subjectTitle: subj.title,
      semesterId: sem.id,
      semesterCode: sem.code,
      semesterName: sem.name,
      courseId: course.id,
      courseCode: course.code,
      courseTitle: course.title,
      createdAt: a.createdAt.toISOString(),
    };
  }

  async listTeacherAssignments(query: AssignmentsListQuery): Promise<TeacherAssignmentDto[]> {
    return [...this.assignments.values()]
      .filter(
        (a) =>
          (!query.teacherId || a.teacherId === query.teacherId) &&
          (!query.subjectId || a.subjectId === query.subjectId),
      )
      .map((a) => this.toAssignmentDto(a));
  }

  async createTeacherAssignment(input: {
    teacherId: string;
    subjectId: string;
    assignedById: string;
  }): Promise<TeacherAssignmentDto> {
    for (const existing of this.assignments.values()) {
      if (existing.teacherId === input.teacherId && existing.subjectId === input.subjectId) {
        throw new ConflictError("Duplicate assignment.");
      }
    }
    const record = { id: crypto.randomUUID(), ...input, createdAt: new Date() };
    this.assignments.set(record.id, record);
    return this.toAssignmentDto(record);
  }

  async deleteTeacherAssignment(assignmentId: string): Promise<TeacherAssignmentDto | null> {
    const existing = this.assignments.get(assignmentId);
    if (!existing) return null;
    this.assignments.delete(assignmentId);
    return this.toAssignmentDto(existing);
  }

  private toEnrollmentDto(e: {
    id: string;
    studentId: string;
    semesterId: string;
    subjectId: string | null;
    status: "ACTIVE" | "DROPPED" | "COMPLETED";
    createdAt: Date;
    updatedAt: Date;
  }): StudentEnrollmentDto {
    const student = this.authStore.users.get(e.studentId)!;
    const sem = this.semesters.get(e.semesterId)!;
    const course = this.courses.get(sem.courseId)!;
    const subj = e.subjectId ? this.subjects.get(e.subjectId)! : null;
    return {
      id: e.id,
      studentId: e.studentId,
      studentEmail: student.email,
      studentDisplayName: student.displayName,
      semesterId: e.semesterId,
      semesterCode: sem.code,
      semesterName: sem.name,
      courseId: course.id,
      courseCode: course.code,
      courseTitle: course.title,
      subjectId: e.subjectId,
      subjectCode: subj?.code ?? null,
      subjectTitle: subj?.title ?? null,
      status: e.status,
      createdAt: e.createdAt.toISOString(),
      updatedAt: e.updatedAt.toISOString(),
    };
  }

  async listStudentEnrollments(query: EnrollmentsListQuery): Promise<StudentEnrollmentDto[]> {
    return [...this.enrollments.values()]
      .filter(
        (e) =>
          (!query.studentId || e.studentId === query.studentId) &&
          (!query.semesterId || e.semesterId === query.semesterId) &&
          (!query.subjectId || e.subjectId === query.subjectId) &&
          (!query.status || e.status === query.status),
      )
      .map((e) => this.toEnrollmentDto(e));
  }

  async createStudentEnrollment(input: {
    studentId: string;
    semesterId: string;
    subjectId: string | null;
    status: "ACTIVE" | "DROPPED" | "COMPLETED";
    enrolledById: string;
  }): Promise<StudentEnrollmentDto> {
    for (const existing of this.enrollments.values()) {
      if (
        existing.studentId === input.studentId &&
        existing.semesterId === input.semesterId &&
        existing.subjectId === input.subjectId
      ) {
        throw new ConflictError("Duplicate enrollment.");
      }
    }
    const now = new Date();
    const record = { id: crypto.randomUUID(), ...input, createdAt: now, updatedAt: now };
    this.enrollments.set(record.id, record);
    return this.toEnrollmentDto(record);
  }

  async updateStudentEnrollment(
    enrollmentId: string,
    input: UpdateStudentEnrollmentRequest,
  ): Promise<StudentEnrollmentDto | null> {
    const existing = this.enrollments.get(enrollmentId);
    if (!existing) return null;
    const updated = { ...existing, status: input.status, updatedAt: new Date() };
    this.enrollments.set(enrollmentId, updated);
    return this.toEnrollmentDto(updated);
  }

  async deleteStudentEnrollment(enrollmentId: string): Promise<StudentEnrollmentDto | null> {
    const existing = this.enrollments.get(enrollmentId);
    if (!existing) return null;
    this.enrollments.delete(enrollmentId);
    return this.toEnrollmentDto(existing);
  }

  async listScopedSubjectsForUser(actor: AuthenticatedUser): Promise<ScopedSubjectDto[]> {
    const result: ScopedSubjectDto[] = [];
    for (const subj of this.subjects.values()) {
      if (subj.isArchived) continue;
      const sem = this.semesters.get(subj.semesterId);
      if (!sem || !sem.isActive) continue;
      const course = this.courses.get(sem.courseId);
      if (!course || course.isArchived) continue;

      const allowed =
        actor.role === "ADMIN"
          ? true
          : actor.role === "TEACHER"
            ? [...this.assignments.values()].some(
                (a) => a.teacherId === actor.id && a.subjectId === subj.id,
              )
            : [...this.enrollments.values()].some(
                (e) =>
                  e.studentId === actor.id &&
                  e.status === "ACTIVE" &&
                  (e.subjectId === subj.id || (e.subjectId === null && e.semesterId === sem.id)),
              );

      if (allowed) {
        result.push({
          subjectId: subj.id,
          subjectCode: subj.code,
          subjectTitle: subj.title,
          subjectDescription: subj.description,
          semesterId: sem.id,
          semesterCode: sem.code,
          semesterName: sem.name,
          courseId: course.id,
          courseCode: course.code,
          courseTitle: course.title,
        });
      }
    }
    return result;
  }
}

export class InMemoryStorageAdapter implements StorageAdapter {
  public readonly objects = new Map<string, Buffer>();

  async putBuffer(key: string, data: Buffer): Promise<StoredObjectMeta> {
    this.objects.set(key, Buffer.from(data));
    return {
      key,
      sizeBytes: data.byteLength,
      sha256: crypto.createHash("sha256").update(data).digest("hex"),
    };
  }

  async putStream(key: string, stream: Readable, maxBytes: number): Promise<StoredObjectMeta> {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of stream) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.byteLength;
      if (total > maxBytes) {
        throw new StorageError("PAYLOAD_TOO_LARGE", "Audio upload exceeds maximum allowed size.");
      }
      chunks.push(buf);
    }
    return this.putBuffer(key, Buffer.concat(chunks));
  }

  async getBuffer(key: string): Promise<Buffer> {
    const found = this.objects.get(key);
    if (!found) throw new StorageError("NOT_FOUND", "Stored object not found.");
    return Buffer.from(found);
  }

  createReadStream(key: string, options?: { start?: number; end?: number }): Readable {
    const found = this.objects.get(key);
    if (!found) throw new StorageError("NOT_FOUND", "Stored object not found.");
    const slice =
      options?.start !== undefined || options?.end !== undefined
        ? found.subarray(options?.start ?? 0, (options?.end ?? found.byteLength - 1) + 1)
        : found;
    const pass = new PassThrough();
    pass.end(slice);
    return pass;
  }

  async headObject(key: string): Promise<{ sizeBytes: number } | null> {
    const found = this.objects.get(key);
    return found ? { sizeBytes: found.byteLength } : null;
  }

  async deleteObject(key: string): Promise<boolean> {
    return this.objects.delete(key);
  }

  async materializeLocalPath(
    key: string,
  ): Promise<{ localPath: string; cleanup: () => Promise<void> }> {
    if (!this.objects.has(key)) throw new StorageError("NOT_FOUND", "Stored object not found.");
    return { localPath: key, cleanup: async () => {} };
  }
}

export class StubAudioInspector implements AudioInspector {
  constructor(
    private readonly storage: InMemoryStorageAdapter,
    public nextResult: AudioInspectionResult = {
      format: "wav",
      codecName: "pcm_s16le",
      durationMs: 120_000,
      sampleRateHz: 16_000,
      channels: 1,
    },
    public rejectError: Error | null = null,
  ) {}

  async inspectFile(params: {
    filePath: string;
    declaredMime: string;
    maxDurationSeconds: number;
  }): Promise<AudioInspectionResult> {
    if (this.rejectError) {
      throw this.rejectError;
    }
    const data = await this.storage.getBuffer(params.filePath);
    if (
      data.subarray(0, 4).toString("ascii") !== "RIFF" &&
      data.subarray(0, 3).toString("ascii") !== "ID3"
    ) {
      throw new Error(
        "StubAudioInspector expected valid RIFF/ID3 bytes unless rejectError overridden.",
      );
    }
    if (this.nextResult.durationMs > params.maxDurationSeconds * 1000) {
      throw new Error("Audio duration exceeds maxDurationSeconds.");
    }
    return this.nextResult;
  }
}

export class TestLecturesStore implements LecturesStore {
  public readonly uploadSessions = new Map<string, StoredUploadSessionRecord>();
  public readonly lectures = new Map<
    string,
    {
      summary: LectureSummaryDto;
      assets: LectureAssetDto[];
      deletedAt: Date | null;
      purgeAfter: Date | null;
      activeTranscriptVersionId: string | null;
      activeNotesVersionId: string | null;
      audioStorageKey: string | null;
      searchableTexts: string[];
    }
  >();

  constructor(
    private readonly authStore: TestAuthStore,
    private readonly academicsStore: TestAcademicsStore,
  ) {}

  async getSubjectScope(
    subjectId: string,
    actorUserId: string,
  ): Promise<SubjectScopeLookup | null> {
    const subj = this.academicsStore.subjects.get(subjectId);
    if (!subj) return null;
    const sem = this.academicsStore.semesters.get(subj.semesterId)!;
    const course = this.academicsStore.courses.get(sem.courseId)!;

    const isTeacherAssigned = [...this.academicsStore.assignments.values()].some(
      (a) => a.teacherId === actorUserId && a.subjectId === subjectId,
    );
    const isStudentEnrolled = [...this.academicsStore.enrollments.values()].some(
      (e) =>
        e.studentId === actorUserId &&
        e.status === "ACTIVE" &&
        (e.subjectId === subjectId || (e.subjectId === null && e.semesterId === sem.id)),
    );

    return {
      subjectId: subj.id,
      semesterId: sem.id,
      courseId: course.id,
      subjectArchived: subj.isArchived,
      semesterActive: sem.isActive,
      courseArchived: course.isArchived,
      isTeacherAssigned,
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
    const record: StoredUploadSessionRecord = {
      ...input,
      uploadedSizeBytes: null,
      uploadedSha256: null,
      status: "PENDING",
    };
    this.uploadSessions.set(record.id, record);
    return { ...record };
  }

  async findUploadSessionById(uploadId: string): Promise<StoredUploadSessionRecord | null> {
    const found = this.uploadSessions.get(uploadId);
    return found ? { ...found } : null;
  }

  async markUploadSessionUploaded(input: {
    uploadId: string;
    sizeBytes: number;
    sha256: string;
    mimeType: string;
  }): Promise<StoredUploadSessionRecord> {
    const existing = this.uploadSessions.get(input.uploadId)!;
    const updated: StoredUploadSessionRecord = {
      ...existing,
      status: "UPLOADED",
      uploadedSizeBytes: input.sizeBytes,
      uploadedSha256: input.sha256,
      declaredMimeType: input.mimeType,
    };
    this.uploadSessions.set(input.uploadId, updated);
    return { ...updated };
  }

  async cancelUploadSession(uploadId: string): Promise<void> {
    const existing = this.uploadSessions.get(uploadId);
    if (existing) {
      this.uploadSessions.set(uploadId, { ...existing, status: "CANCELLED" });
    }
  }

  readonly processingRuns = new Map<string, ProcessingRunDto>();
  readonly outboxEvents = new Map<
    string,
    {
      id: string;
      eventType: string;
      status: "PENDING" | "PUBLISHED" | "FAILED";
      payload: LectureProcessingJobPayload;
    }
  >();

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
    const session = this.uploadSessions.get(input.uploadId)!;
    const subj = this.academicsStore.subjects.get(session.subjectId)!;
    const sem = this.academicsStore.semesters.get(session.semesterId)!;
    const course = this.academicsStore.courses.get(session.courseId)!;
    const owner = this.authStore.users.get(session.teacherId)!;
    const now = new Date().toISOString();

    const initialJob: LectureProcessingJobPayload = {
      outboxEventId: input.outboxEventId,
      lectureId: input.lectureId,
      runId: input.runId,
      triggerType: "INITIAL_UPLOAD",
      requestedByUserId: owner.id,
    };

    const summary: LectureSummaryDto = {
      id: input.lectureId,
      title: session.title,
      description: session.description,
      languageHint: session.languageHint,
      lectureDate: session.lectureDate ? session.lectureDate.toISOString().slice(0, 10) : null,
      courseId: course.id,
      courseCode: course.code,
      courseTitle: course.title,
      semesterId: sem.id,
      semesterCode: sem.code,
      semesterName: sem.name,
      subjectId: subj.id,
      subjectCode: subj.code,
      subjectTitle: subj.title,
      ownerTeacherId: owner.id,
      ownerTeacherName: owner.displayName,
      processingStatus: "QUEUED",
      publicationStatus: "DRAFT",
      publishedAt: null,
      durationMs: input.durationMs,
      createdAt: now,
      updatedAt: now,
    };

    this.lectures.set(summary.id, {
      summary,
      assets: [
        {
          id: input.assetId,
          kind: "ORIGINAL_AUDIO",
          mimeType: input.mimeType,
          originalFilename: session.declaredFilename,
          sizeBytes: input.sizeBytes,
          durationMs: input.durationMs,
          createdAt: now,
        },
      ],
      deletedAt: null,
      purgeAfter: null,
      activeTranscriptVersionId: null,
      activeNotesVersionId: null,
      audioStorageKey: session.storageKey,
      searchableTexts: [],
    });
    this.processingRuns.set(input.runId, {
      id: input.runId,
      lectureId: summary.id,
      triggerType: "INITIAL_UPLOAD",
      status: "QUEUED",
      currentStage: "QUEUED",
      progressPercent: 0,
      stageMessage: "Queued for audio processing",
      attemptCount: 0,
      startedAt: null,
      finishedAt: null,
      errorCode: null,
      safeErrorMessage: null,
      createdByUserId: owner.id,
      createdAt: now,
      updatedAt: now,
    });
    this.outboxEvents.set(input.outboxEventId, {
      id: input.outboxEventId,
      eventType: OUTBOX_EVENT_PROCESSING_REQUESTED,
      status: "PENDING",
      payload: initialJob,
    });
    this.uploadSessions.set(session.id, { ...session, status: "COMPLETED" });
    return { summary, initialJob };
  }

  async listLecturesForActor(
    actor: AuthenticatedUser,
    query: LecturesListQuery,
  ): Promise<LectureSummaryDto[]> {
    const searchTerm = (query.q ?? query.search)?.trim().toLowerCase();
    const result: LectureSummaryDto[] = [];
    for (const item of this.lectures.values()) {
      if (item.deletedAt !== null || item.summary.publicationStatus === "TRASHED") continue;
      if (query.subjectId && item.summary.subjectId !== query.subjectId) continue;
      if (query.semesterId && item.summary.semesterId !== query.semesterId) continue;
      if (query.courseId && item.summary.courseId !== query.courseId) continue;
      if (query.processingStatus && item.summary.processingStatus !== query.processingStatus) {
        continue;
      }
      if (searchTerm) {
        const haystacks = [
          item.summary.title,
          item.summary.description,
          item.summary.subjectTitle,
          ...item.searchableTexts,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystacks.includes(searchTerm)) {
          continue;
        }
      }

      if (actor.role === "ADMIN") {
        if (query.publicationStatus && item.summary.publicationStatus !== query.publicationStatus) {
          continue;
        }
        result.push(item.summary);
        continue;
      }

      if (actor.role === "TEACHER") {
        if (query.publicationStatus && item.summary.publicationStatus !== query.publicationStatus) {
          continue;
        }
        const assigned = [...this.academicsStore.assignments.values()].some(
          (a) => a.teacherId === actor.id && a.subjectId === item.summary.subjectId,
        );
        if (item.summary.ownerTeacherId === actor.id || assigned) {
          result.push(item.summary);
        }
        continue;
      }

      if (item.summary.publicationStatus !== "PUBLISHED") continue;
      const enrolled = [...this.academicsStore.enrollments.values()].some(
        (e) =>
          e.studentId === actor.id &&
          e.status === "ACTIVE" &&
          (e.subjectId === item.summary.subjectId ||
            (e.subjectId === null && e.semesterId === item.summary.semesterId)),
      );
      if (enrolled) {
        result.push(item.summary);
      }
    }
    return result;
  }

  async findLectureForActor(
    lectureId: string,
    actorUserId: string,
  ): Promise<StoredLectureAccessRecord | null> {
    const item = this.lectures.get(lectureId);
    if (!item) return null;
    const isTeacherAssigned = [...this.academicsStore.assignments.values()].some(
      (a) => a.teacherId === actorUserId && a.subjectId === item.summary.subjectId,
    );
    const isStudentEnrolled = [...this.academicsStore.enrollments.values()].some(
      (e) =>
        e.studentId === actorUserId &&
        e.status === "ACTIVE" &&
        (e.subjectId === item.summary.subjectId ||
          (e.subjectId === null && e.semesterId === item.summary.semesterId)),
    );
    const chosenAsset = item.assets.find((a) => a.kind === "ORIGINAL_AUDIO") ?? item.assets[0];
    return {
      summary: item.summary,
      assets: item.assets,
      deletedAt: item.deletedAt,
      purgeAfter: item.purgeAfter,
      activeTranscriptVersionId: item.activeTranscriptVersionId,
      activeNotesVersionId: item.activeNotesVersionId,
      audioAsset:
        chosenAsset && item.audioStorageKey
          ? {
              storageKey: item.audioStorageKey,
              mimeType: chosenAsset.mimeType,
              originalFilename: chosenAsset.originalFilename,
              sizeBytes: chosenAsset.sizeBytes,
            }
          : null,
      isTeacherAssigned,
      isStudentEnrolled,
    };
  }

  async publishLecture(input: {
    lectureId: string;
    publishedById: string;
    publishedAt: Date;
  }): Promise<LectureSummaryDto> {
    const item = this.lectures.get(input.lectureId)!;
    const updated: LectureSummaryDto = {
      ...item.summary,
      publicationStatus: "PUBLISHED",
      processingStatus: "COMPLETED",
      publishedAt: input.publishedAt.toISOString(),
      updatedAt: input.publishedAt.toISOString(),
    };
    this.lectures.set(input.lectureId, { ...item, summary: updated });
    return updated;
  }

  async unpublishLecture(input: { lectureId: string }): Promise<LectureSummaryDto> {
    const item = this.lectures.get(input.lectureId)!;
    const updated: LectureSummaryDto = {
      ...item.summary,
      publicationStatus: "UNPUBLISHED",
      updatedAt: new Date().toISOString(),
    };
    this.lectures.set(input.lectureId, { ...item, summary: updated });
    return updated;
  }
}

export class InMemoryProcessingQueueClient implements ProcessingQueueClient {
  readonly enqueuedJobs: LectureProcessingJobPayload[] = [];
  readonly removedRunIds: string[] = [];
  readonly publishedEvents: ProcessingProgressEvent[] = [];
  private readonly listeners = new Map<string, Set<(event: ProcessingProgressEvent) => void>>();

  async enqueueProcessingRun(payload: LectureProcessingJobPayload): Promise<void> {
    this.enqueuedJobs.push(payload);
  }

  async removeQueuedRun(runId: string): Promise<void> {
    this.removedRunIds.push(runId);
  }

  async publishProgressEvent(event: ProcessingProgressEvent): Promise<void> {
    this.publishedEvents.push(event);
    const set = this.listeners.get(event.lectureId);
    if (set) {
      for (const listener of set) {
        listener(event);
      }
    }
  }

  async subscribeLectureEvents(
    lectureId: string,
    onEvent: (event: ProcessingProgressEvent) => void,
  ): Promise<() => Promise<void>> {
    let set = this.listeners.get(lectureId);
    if (!set) {
      set = new Set();
      this.listeners.set(lectureId, set);
    }
    set.add(onEvent);
    return async () => {
      set.delete(onEvent);
    };
  }

  async close(): Promise<void> {
    this.listeners.clear();
  }
}

export class InMemoryProcessingStore implements ProcessingStore {
  constructor(private readonly lecturesStore: TestLecturesStore) {}

  async findLectureScopeForActor(
    lectureId: string,
    actorUserId: string,
  ): Promise<LectureProcessingScopeRecord | null> {
    const access = await this.lecturesStore.findLectureForActor(lectureId, actorUserId);
    if (!access) {
      return null;
    }
    const runs = [...this.lecturesStore.processingRuns.values()]
      .filter((r) => r.lectureId === lectureId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return {
      id: access.summary.id,
      ownerTeacherId: access.summary.ownerTeacherId,
      subjectId: access.summary.subjectId,
      courseId: access.summary.courseId,
      semesterId: access.summary.semesterId,
      processingStatus: access.summary.processingStatus,
      publicationStatus: access.summary.publicationStatus,
      deletedAt: access.deletedAt,
      purgeAfter: access.purgeAfter,
      isTeacherAssigned: access.isTeacherAssigned,
      isStudentEnrolled: access.isStudentEnrolled,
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
  }): Promise<{
    run: ProcessingRunDto;
    job: LectureProcessingJobPayload;
    lectureProcessingStatus: LectureProcessingStatus;
  }> {
    const hasActive = [...this.lecturesStore.processingRuns.values()].some(
      (r) => r.lectureId === input.lectureId && (r.status === "QUEUED" || r.status === "RUNNING"),
    );
    if (hasActive) {
      throw new AppError({
        statusCode: 409,
        code: "CONFLICT",
        message: "Processing is already active for this lecture.",
      });
    }

    const lecture = this.lecturesStore.lectures.get(input.lectureId)!;
    const now = new Date().toISOString();
    lecture.summary = {
      ...lecture.summary,
      processingStatus: "QUEUED",
      updatedAt: now,
    };

    const run: ProcessingRunDto = {
      id: input.runId,
      lectureId: input.lectureId,
      triggerType: input.triggerType,
      status: "QUEUED",
      currentStage: "QUEUED",
      progressPercent: 0,
      stageMessage: input.stageMessage,
      attemptCount: 0,
      startedAt: null,
      finishedAt: null,
      errorCode: null,
      safeErrorMessage: null,
      createdByUserId: input.requestedByUserId,
      createdAt: now,
      updatedAt: now,
    };
    this.lecturesStore.processingRuns.set(run.id, run);

    const job: LectureProcessingJobPayload = {
      outboxEventId: input.outboxEventId,
      lectureId: input.lectureId,
      runId: input.runId,
      triggerType: input.triggerType,
      requestedByUserId: input.requestedByUserId,
    };
    this.lecturesStore.outboxEvents.set(input.outboxEventId, {
      id: input.outboxEventId,
      eventType: OUTBOX_EVENT_PROCESSING_REQUESTED,
      status: "PENDING",
      payload: job,
    });

    return {
      run,
      job,
      lectureProcessingStatus: "QUEUED",
    };
  }

  async cancelActiveProcessingRun(input: {
    lectureId: string;
    cancelledByUserId: string;
  }): Promise<{
    run: ProcessingRunDto;
    lectureProcessingStatus: LectureProcessingStatus;
  } | null> {
    const active = [...this.lecturesStore.processingRuns.values()]
      .filter(
        (r) => r.lectureId === input.lectureId && (r.status === "QUEUED" || r.status === "RUNNING"),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (!active) {
      return null;
    }
    const now = new Date().toISOString();
    const updatedRun: ProcessingRunDto = {
      ...active,
      status: "CANCELLED",
      currentStage: "CANCELLED",
      finishedAt: now,
      stageMessage: "Processing cancelled.",
      updatedAt: now,
    };
    this.lecturesStore.processingRuns.set(updatedRun.id, updatedRun);
    const lecture = this.lecturesStore.lectures.get(input.lectureId)!;
    lecture.summary = {
      ...lecture.summary,
      processingStatus: "CANCELLED",
      updatedAt: now,
    };
    return {
      run: updatedRun,
      lectureProcessingStatus: "CANCELLED",
    };
  }

  async markOutboxPublished(outboxEventId: string): Promise<void> {
    const ev = this.lecturesStore.outboxEvents.get(outboxEventId);
    if (ev && ev.status === "PENDING") {
      ev.status = "PUBLISHED";
    }
  }

  async listAdminJobs(query: AdminJobsListQuery): Promise<AdminJobSummaryDto[]> {
    return [...this.lecturesStore.processingRuns.values()]
      .filter(
        (r) =>
          (!query.status || r.status === query.status) &&
          (!query.lectureId || r.lectureId === query.lectureId),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, query.limit)
      .map((r) => {
        const lecture = this.lecturesStore.lectures.get(r.lectureId)!.summary;
        return {
          ...r,
          lectureTitle: lecture.title,
          lectureProcessingStatus: lecture.processingStatus,
          subjectCode: lecture.subjectCode,
          subjectTitle: lecture.subjectTitle,
          ownerTeacherName: lecture.ownerTeacherName,
        };
      });
  }

  async findAdminJobById(runId: string): Promise<AdminJobSummaryDto | null> {
    const run = this.lecturesStore.processingRuns.get(runId);
    if (!run) {
      return null;
    }
    const lecture = this.lecturesStore.lectures.get(run.lectureId)!.summary;
    return {
      ...run,
      lectureTitle: lecture.title,
      lectureProcessingStatus: lecture.processingStatus,
      subjectCode: lecture.subjectCode,
      subjectTitle: lecture.subjectTitle,
      ownerTeacherName: lecture.ownerTeacherName,
    };
  }
}
