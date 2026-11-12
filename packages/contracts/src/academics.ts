import { z } from "zod";
import { UserRoleSchema, UserStatusSchema } from "./common.js";

export const EnrollmentStatusSchema = z.enum(["ACTIVE", "DROPPED", "COMPLETED"]);
export type EnrollmentStatus = z.infer<typeof EnrollmentStatusSchema>;

const NormalizedCodeSchema = z
  .string()
  .trim()
  .min(2, "Code must be at least 2 characters.")
  .max(40, "Code must not exceed 40 characters.")
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
    "Code may only contain letters, numbers, '.', '-', or '_'.",
  )
  .transform((value) => value.toUpperCase());

export const CourseDtoSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  title: z.string(),
  description: z.string(),
  isArchived: z.boolean(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type CourseDto = z.infer<typeof CourseDtoSchema>;

export const CreateCourseRequestSchema = z.object({
  code: NormalizedCodeSchema,
  title: z.string().trim().min(2, "Course title is required.").max(160),
  description: z.string().trim().max(1000).default(""),
});
export type CreateCourseRequest = z.infer<typeof CreateCourseRequestSchema>;

export const UpdateCourseRequestSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(1000).optional(),
  isArchived: z.boolean().optional(),
});
export type UpdateCourseRequest = z.infer<typeof UpdateCourseRequestSchema>;

export const CoursesListQuerySchema = z.object({
  includeArchived: z.coerce.boolean().default(false),
});
export type CoursesListQuery = z.infer<typeof CoursesListQuerySchema>;

export const SemesterDtoSchema = z.object({
  id: z.string().uuid(),
  courseId: z.string().uuid(),
  courseCode: z.string(),
  courseTitle: z.string(),
  code: z.string(),
  name: z.string(),
  startsAt: z.string().datetime().nullable(),
  endsAt: z.string().datetime().nullable(),
  isActive: z.boolean(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type SemesterDto = z.infer<typeof SemesterDtoSchema>;

export const CreateSemesterRequestSchema = z
  .object({
    courseId: z.string().uuid(),
    code: NormalizedCodeSchema,
    name: z.string().trim().min(2, "Semester name is required.").max(120),
    startsAt: z.string().datetime().nullable().optional(),
    endsAt: z.string().datetime().nullable().optional(),
    isActive: z.boolean().default(true),
  })
  .refine(
    (data) => {
      if (!data.startsAt || !data.endsAt) return true;
      return new Date(data.endsAt).getTime() > new Date(data.startsAt).getTime();
    },
    {
      message: "End date must be after start date.",
      path: ["endsAt"],
    },
  );
export type CreateSemesterRequest = z.infer<typeof CreateSemesterRequestSchema>;

export const UpdateSemesterRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    startsAt: z.string().datetime().nullable().optional(),
    endsAt: z.string().datetime().nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (data) => {
      if (!data.startsAt || !data.endsAt) return true;
      return new Date(data.endsAt).getTime() > new Date(data.startsAt).getTime();
    },
    {
      message: "End date must be after start date.",
      path: ["endsAt"],
    },
  );
export type UpdateSemesterRequest = z.infer<typeof UpdateSemesterRequestSchema>;

export const SemestersListQuerySchema = z.object({
  courseId: z.string().uuid().optional(),
  includeInactive: z.coerce.boolean().default(false),
});
export type SemestersListQuery = z.infer<typeof SemestersListQuerySchema>;

export const SubjectDtoSchema = z.object({
  id: z.string().uuid(),
  semesterId: z.string().uuid(),
  semesterCode: z.string(),
  semesterName: z.string(),
  courseId: z.string().uuid(),
  courseCode: z.string(),
  courseTitle: z.string(),
  code: z.string(),
  title: z.string(),
  description: z.string(),
  isArchived: z.boolean(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type SubjectDto = z.infer<typeof SubjectDtoSchema>;

export const CreateSubjectRequestSchema = z.object({
  semesterId: z.string().uuid(),
  code: NormalizedCodeSchema,
  title: z.string().trim().min(2, "Subject title is required.").max(160),
  description: z.string().trim().max(1000).default(""),
});
export type CreateSubjectRequest = z.infer<typeof CreateSubjectRequestSchema>;

export const UpdateSubjectRequestSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(1000).optional(),
  isArchived: z.boolean().optional(),
});
export type UpdateSubjectRequest = z.infer<typeof UpdateSubjectRequestSchema>;

export const SubjectsListQuerySchema = z.object({
  semesterId: z.string().uuid().optional(),
  courseId: z.string().uuid().optional(),
  includeArchived: z.coerce.boolean().default(false),
});
export type SubjectsListQuery = z.infer<typeof SubjectsListQuerySchema>;

export const AdminUserDtoSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  displayName: z.string(),
  role: UserRoleSchema,
  status: UserStatusSchema,
  mustChangePassword: z.boolean(),
  lastLoginAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type AdminUserDto = z.infer<typeof AdminUserDtoSchema>;

export const UsersListQuerySchema = z.object({
  role: UserRoleSchema.optional(),
  status: UserStatusSchema.optional(),
  search: z.string().trim().max(120).optional(),
});
export type UsersListQuery = z.infer<typeof UsersListQuerySchema>;

export function buildCreateUserRequestSchema(passwordMinLength = 12) {
  return z.object({
    email: z
      .string()
      .trim()
      .email("Enter a valid email address.")
      .max(320)
      .transform((value) => value.toLowerCase()),
    displayName: z.string().trim().min(2, "Display name is required.").max(120),
    role: UserRoleSchema,
    status: z.enum(["ACTIVE", "INVITED"]).default("INVITED"),
    temporaryPassword: z
      .string()
      .min(passwordMinLength, `Password must be at least ${passwordMinLength} characters.`)
      .max(256, "Password must not exceed 256 characters."),
  });
}
export type CreateUserRequest = z.infer<ReturnType<typeof buildCreateUserRequestSchema>>;

export const UpdateUserRequestSchema = z.object({
  displayName: z.string().trim().min(2).max(120).optional(),
  role: UserRoleSchema.optional(),
  status: UserStatusSchema.optional(),
});
export type UpdateUserRequest = z.infer<typeof UpdateUserRequestSchema>;

export function buildResetUserPasswordRequestSchema(passwordMinLength = 12) {
  return z.object({
    temporaryPassword: z
      .string()
      .min(passwordMinLength, `Password must be at least ${passwordMinLength} characters.`)
      .max(256, "Password must not exceed 256 characters."),
  });
}
export type ResetUserPasswordRequest = z.infer<
  ReturnType<typeof buildResetUserPasswordRequestSchema>
>;

export const TeacherAssignmentDtoSchema = z.object({
  id: z.string().uuid(),
  teacherId: z.string().uuid(),
  teacherEmail: z.string().email(),
  teacherDisplayName: z.string(),
  subjectId: z.string().uuid(),
  subjectCode: z.string(),
  subjectTitle: z.string(),
  semesterId: z.string().uuid(),
  semesterCode: z.string(),
  semesterName: z.string(),
  courseId: z.string().uuid(),
  courseCode: z.string(),
  courseTitle: z.string(),
  createdAt: z.string().datetime(),
});
export type TeacherAssignmentDto = z.infer<typeof TeacherAssignmentDtoSchema>;

export const CreateTeacherAssignmentRequestSchema = z.object({
  subjectId: z.string().uuid(),
});
export type CreateTeacherAssignmentRequest = z.infer<typeof CreateTeacherAssignmentRequestSchema>;

export const AssignmentsListQuerySchema = z.object({
  teacherId: z.string().uuid().optional(),
  subjectId: z.string().uuid().optional(),
});
export type AssignmentsListQuery = z.infer<typeof AssignmentsListQuerySchema>;

export const StudentEnrollmentDtoSchema = z.object({
  id: z.string().uuid(),
  studentId: z.string().uuid(),
  studentEmail: z.string().email(),
  studentDisplayName: z.string(),
  semesterId: z.string().uuid(),
  semesterCode: z.string(),
  semesterName: z.string(),
  courseId: z.string().uuid(),
  courseCode: z.string(),
  courseTitle: z.string(),
  subjectId: z.string().uuid().nullable(),
  subjectCode: z.string().nullable(),
  subjectTitle: z.string().nullable(),
  status: EnrollmentStatusSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type StudentEnrollmentDto = z.infer<typeof StudentEnrollmentDtoSchema>;

export const CreateStudentEnrollmentRequestSchema = z.object({
  semesterId: z.string().uuid(),
  subjectId: z.string().uuid().nullable().optional(),
  status: EnrollmentStatusSchema.default("ACTIVE"),
});
export type CreateStudentEnrollmentRequest = z.infer<typeof CreateStudentEnrollmentRequestSchema>;

export const UpdateStudentEnrollmentRequestSchema = z.object({
  status: EnrollmentStatusSchema,
});
export type UpdateStudentEnrollmentRequest = z.infer<typeof UpdateStudentEnrollmentRequestSchema>;

export const EnrollmentsListQuerySchema = z.object({
  studentId: z.string().uuid().optional(),
  semesterId: z.string().uuid().optional(),
  subjectId: z.string().uuid().optional(),
  status: EnrollmentStatusSchema.optional(),
});
export type EnrollmentsListQuery = z.infer<typeof EnrollmentsListQuerySchema>;

export const ScopedSubjectDtoSchema = z.object({
  subjectId: z.string().uuid(),
  subjectCode: z.string(),
  subjectTitle: z.string(),
  subjectDescription: z.string(),
  semesterId: z.string().uuid(),
  semesterCode: z.string(),
  semesterName: z.string(),
  courseId: z.string().uuid(),
  courseCode: z.string(),
  courseTitle: z.string(),
});
export type ScopedSubjectDto = z.infer<typeof ScopedSubjectDtoSchema>;
