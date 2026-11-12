import type {
  AdminUserDto,
  CourseDto,
  EnrollmentStatus,
  SemesterDto,
  StudentEnrollmentDto,
  SubjectDto,
  TeacherAssignmentDto,
} from "@slate/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest, type ApiClientError } from "../lib/api-client";

type AcademicsTab = "courses" | "semesters" | "subjects" | "assignments" | "enrollments";

const TAB_LABELS: ReadonlyArray<{ id: AcademicsTab; label: string }> = [
  { id: "courses", label: "Courses" },
  { id: "semesters", label: "Semesters" },
  { id: "subjects", label: "Subjects" },
  { id: "assignments", label: "Teacher Assignments" },
  { id: "enrollments", label: "Student Enrollments" },
];

export function AdminAcademicsPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<AcademicsTab>("courses");
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  // Course form state
  const [courseCode, setCourseCode] = useState("");
  const [courseTitle, setCourseTitle] = useState("");
  const [courseDesc, setCourseDesc] = useState("");

  // Semester form state
  const [semCourseId, setSemCourseId] = useState("");
  const [semCode, setSemCode] = useState("");
  const [semName, setSemName] = useState("");

  // Subject form state
  const [subjSemesterId, setSubjSemesterId] = useState("");
  const [subjCode, setSubjCode] = useState("");
  const [subjTitle, setSubjTitle] = useState("");

  // Assignment form state
  const [assignTeacherId, setAssignTeacherId] = useState("");
  const [assignSubjectId, setAssignSubjectId] = useState("");

  // Enrollment form state
  const [enrollStudentId, setEnrollStudentId] = useState("");
  const [enrollSemesterId, setEnrollSemesterId] = useState("");
  const [enrollSubjectId, setEnrollSubjectId] = useState("");

  const coursesQuery = useQuery<{ items: CourseDto[] }, ApiClientError>({
    queryKey: ["admin", "courses"],
    queryFn: ({ signal }) =>
      apiRequest<{ items: CourseDto[] }>("/api/v1/admin/courses?includeArchived=true", { signal }),
    retry: false,
  });

  const semestersQuery = useQuery<{ items: SemesterDto[] }, ApiClientError>({
    queryKey: ["admin", "semesters"],
    queryFn: ({ signal }) =>
      apiRequest<{ items: SemesterDto[] }>("/api/v1/admin/semesters?includeInactive=true", {
        signal,
      }),
    retry: false,
  });

  const subjectsQuery = useQuery<{ items: SubjectDto[] }, ApiClientError>({
    queryKey: ["admin", "subjects"],
    queryFn: ({ signal }) =>
      apiRequest<{ items: SubjectDto[] }>("/api/v1/admin/subjects?includeArchived=true", {
        signal,
      }),
    retry: false,
  });

  const teachersQuery = useQuery<{ items: AdminUserDto[] }, ApiClientError>({
    queryKey: ["admin", "users", "TEACHER"],
    queryFn: ({ signal }) =>
      apiRequest<{ items: AdminUserDto[] }>("/api/v1/admin/users?role=TEACHER", { signal }),
    retry: false,
  });

  const studentsQuery = useQuery<{ items: AdminUserDto[] }, ApiClientError>({
    queryKey: ["admin", "users", "STUDENT"],
    queryFn: ({ signal }) =>
      apiRequest<{ items: AdminUserDto[] }>("/api/v1/admin/users?role=STUDENT", { signal }),
    retry: false,
  });

  const assignmentsQuery = useQuery<{ items: TeacherAssignmentDto[] }, ApiClientError>({
    queryKey: ["admin", "assignments"],
    queryFn: ({ signal }) =>
      apiRequest<{ items: TeacherAssignmentDto[] }>("/api/v1/admin/assignments", { signal }),
    retry: false,
  });

  const enrollmentsQuery = useQuery<{ items: StudentEnrollmentDto[] }, ApiClientError>({
    queryKey: ["admin", "enrollments"],
    queryFn: ({ signal }) =>
      apiRequest<{ items: StudentEnrollmentDto[] }>("/api/v1/admin/enrollments", { signal }),
    retry: false,
  });

  function notifySuccess(msg: string, keys: string[][]) {
    setBannerError(null);
    setBannerSuccess(msg);
    for (const key of keys) {
      void queryClient.invalidateQueries({ queryKey: key });
    }
  }

  function notifyError(err: ApiClientError) {
    setBannerSuccess(null);
    setBannerError(err.message);
  }

  const createCourse = useMutation<CourseDto, ApiClientError, void>({
    mutationFn: () =>
      apiRequest<CourseDto>("/api/v1/admin/courses", {
        method: "POST",
        body: { code: courseCode, title: courseTitle, description: courseDesc },
      }),
    onSuccess: (created) => {
      setCourseCode("");
      setCourseTitle("");
      setCourseDesc("");
      notifySuccess(`Created course ${created.code}.`, [["admin", "courses"]]);
    },
    onError: notifyError,
  });

  const toggleCourseArchive = useMutation<
    CourseDto,
    ApiClientError,
    { id: string; isArchived: boolean }
  >({
    mutationFn: ({ id, isArchived }) =>
      apiRequest<CourseDto>(`/api/v1/admin/courses/${id}`, {
        method: "PATCH",
        body: { isArchived },
      }),
    onSuccess: (updated) => {
      notifySuccess(`Updated course ${updated.code}.`, [["admin", "courses"]]);
    },
    onError: notifyError,
  });

  const createSemester = useMutation<SemesterDto, ApiClientError, void>({
    mutationFn: () =>
      apiRequest<SemesterDto>("/api/v1/admin/semesters", {
        method: "POST",
        body: { courseId: semCourseId, code: semCode, name: semName, isActive: true },
      }),
    onSuccess: (created) => {
      setSemCode("");
      setSemName("");
      notifySuccess(`Created semester ${created.code}.`, [["admin", "semesters"]]);
    },
    onError: notifyError,
  });

  const createSubject = useMutation<SubjectDto, ApiClientError, void>({
    mutationFn: () =>
      apiRequest<SubjectDto>("/api/v1/admin/subjects", {
        method: "POST",
        body: { semesterId: subjSemesterId, code: subjCode, title: subjTitle },
      }),
    onSuccess: (created) => {
      setSubjCode("");
      setSubjTitle("");
      notifySuccess(`Created subject ${created.code}.`, [["admin", "subjects"]]);
    },
    onError: notifyError,
  });

  const createAssignment = useMutation<TeacherAssignmentDto, ApiClientError, void>({
    mutationFn: () =>
      apiRequest<TeacherAssignmentDto>(`/api/v1/admin/users/${assignTeacherId}/assignments`, {
        method: "POST",
        body: { subjectId: assignSubjectId },
      }),
    onSuccess: () => {
      notifySuccess("Assigned teacher to subject.", [["admin", "assignments"]]);
    },
    onError: notifyError,
  });

  const removeAssignment = useMutation<void, ApiClientError, string>({
    mutationFn: (assignmentId) =>
      apiRequest<void>(`/api/v1/admin/assignments/${assignmentId}`, { method: "DELETE" }),
    onSuccess: () => {
      notifySuccess("Removed teacher assignment.", [["admin", "assignments"]]);
    },
    onError: notifyError,
  });

  const createEnrollment = useMutation<StudentEnrollmentDto, ApiClientError, void>({
    mutationFn: () =>
      apiRequest<StudentEnrollmentDto>(`/api/v1/admin/students/${enrollStudentId}/enrollments`, {
        method: "POST",
        body: {
          semesterId: enrollSemesterId,
          subjectId: enrollSubjectId || null,
          status: "ACTIVE",
        },
      }),
    onSuccess: () => {
      notifySuccess("Enrolled student.", [["admin", "enrollments"]]);
    },
    onError: notifyError,
  });

  const updateEnrollmentStatus = useMutation<
    StudentEnrollmentDto,
    ApiClientError,
    { id: string; status: EnrollmentStatus }
  >({
    mutationFn: ({ id, status }) =>
      apiRequest<StudentEnrollmentDto>(`/api/v1/admin/enrollments/${id}`, {
        method: "PATCH",
        body: { status },
      }),
    onSuccess: () => {
      notifySuccess("Updated enrollment status.", [["admin", "enrollments"]]);
    },
    onError: notifyError,
  });

  const courses = coursesQuery.data?.items ?? [];
  const semesters = semestersQuery.data?.items ?? [];
  const subjects = subjectsQuery.data?.items ?? [];
  const teachers = teachersQuery.data?.items ?? [];
  const students = studentsQuery.data?.items ?? [];

  function submitCourse(e: FormEvent) {
    e.preventDefault();
    createCourse.mutate();
  }

  function submitSemester(e: FormEvent) {
    e.preventDefault();
    createSemester.mutate();
  }

  function submitSubject(e: FormEvent) {
    e.preventDefault();
    createSubject.mutate();
  }

  function submitAssignment(e: FormEvent) {
    e.preventDefault();
    createAssignment.mutate();
  }

  function submitEnrollment(e: FormEvent) {
    e.preventDefault();
    createEnrollment.mutate();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Academic Structure</h1>
        <p className="text-sm text-text-muted mt-1">
          Configure courses, semesters, subjects, teacher assignments, and student enrollments.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Academic administration sections"
        className="flex flex-wrap gap-1.5 border-b border-border pb-2"
      >
        {TAB_LABELS.map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={selected}
              onClick={() => {
                setActiveTab(tab.id);
                setBannerError(null);
                setBannerSuccess(null);
              }}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                selected
                  ? "bg-primary text-primary-fg"
                  : "text-text-muted hover:bg-surface-elevated hover:text-text"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {bannerError ? (
        <div
          role="alert"
          className="rounded-md border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger"
        >
          {bannerError}
        </div>
      ) : null}

      {bannerSuccess ? (
        <div
          role="status"
          className="rounded-md border border-success/30 bg-success-bg px-3 py-2 text-sm text-success"
        >
          {bannerSuccess}
        </div>
      ) : null}

      {activeTab === "courses" ? (
        <section className="rounded-xl border border-border bg-surface p-5 shadow-sm space-y-5">
          <form onSubmit={submitCourse} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <div>
              <label
                htmlFor="course-code"
                className="block text-xs font-medium text-text-muted mb-1"
              >
                Course code
              </label>
              <input
                id="course-code"
                required
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value)}
                placeholder="BTECH-CS"
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="course-title"
                className="block text-xs font-medium text-text-muted mb-1"
              >
                Title
              </label>
              <input
                id="course-title"
                required
                value={courseTitle}
                onChange={(e) => setCourseTitle(e.target.value)}
                placeholder="B.Tech Computer Science"
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="course-desc"
                className="block text-xs font-medium text-text-muted mb-1"
              >
                Description
              </label>
              <input
                id="course-desc"
                value={courseDesc}
                onChange={(e) => setCourseDesc(e.target.value)}
                placeholder="Optional summary"
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={createCourse.isPending}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-fg hover:bg-primary-hover"
            >
              Add Course
            </button>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs uppercase text-text-muted">
                <tr>
                  <th className="py-2 pr-4">Code</th>
                  <th className="py-2 pr-4">Title</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {courses.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2 pr-4 font-mono text-xs">{c.code}</td>
                    <td className="py-2 pr-4 font-medium">{c.title}</td>
                    <td className="py-2 pr-4">
                      <StatusBadge tone={c.isArchived ? "neutral" : "success"}>
                        {c.isArchived ? "Archived" : "Active"}
                      </StatusBadge>
                    </td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          toggleCourseArchive.mutate({ id: c.id, isArchived: !c.isArchived })
                        }
                        className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-surface-elevated"
                      >
                        {c.isArchived ? "Restore" : "Archive"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {activeTab === "semesters" ? (
        <section className="rounded-xl border border-border bg-surface p-5 shadow-sm space-y-5">
          <form
            onSubmit={submitSemester}
            className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label
                htmlFor="sem-course"
                className="block text-xs font-medium text-text-muted mb-1"
              >
                Course
              </label>
              <select
                id="sem-course"
                required
                value={semCourseId}
                onChange={(e) => setSemCourseId(e.target.value)}
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
              >
                <option value="">Select course...</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sem-code" className="block text-xs font-medium text-text-muted mb-1">
                Semester code
              </label>
              <input
                id="sem-code"
                required
                value={semCode}
                onChange={(e) => setSemCode(e.target.value)}
                placeholder="2026-FALL"
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="sem-name" className="block text-xs font-medium text-text-muted mb-1">
                Name
              </label>
              <input
                id="sem-name"
                required
                value={semName}
                onChange={(e) => setSemName(e.target.value)}
                placeholder="Fall 2026"
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={createSemester.isPending}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-fg hover:bg-primary-hover"
            >
              Add Semester
            </button>
          </form>

          <ul className="divide-y divide-border text-sm">
            {semesters.map((s) => (
              <li key={s.id} className="py-2.5 flex items-center justify-between gap-4">
                <div>
                  <span className="font-mono text-xs text-text-muted mr-2">{s.courseCode}</span>
                  <span className="font-medium">{s.name}</span>{" "}
                  <span className="text-xs text-text-muted">({s.code})</span>
                </div>
                <StatusBadge tone={s.isActive ? "success" : "neutral"}>
                  {s.isActive ? "Active" : "Inactive"}
                </StatusBadge>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {activeTab === "subjects" ? (
        <section className="rounded-xl border border-border bg-surface p-5 shadow-sm space-y-5">
          <form
            onSubmit={submitSubject}
            className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label htmlFor="subj-sem" className="block text-xs font-medium text-text-muted mb-1">
                Semester
              </label>
              <select
                id="subj-sem"
                required
                value={subjSemesterId}
                onChange={(e) => setSubjSemesterId(e.target.value)}
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
              >
                <option value="">Select semester...</option>
                {semesters.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.courseCode} / {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="subj-code" className="block text-xs font-medium text-text-muted mb-1">
                Subject code
              </label>
              <input
                id="subj-code"
                required
                value={subjCode}
                onChange={(e) => setSubjCode(e.target.value)}
                placeholder="DSA201"
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="subj-title"
                className="block text-xs font-medium text-text-muted mb-1"
              >
                Subject title
              </label>
              <input
                id="subj-title"
                required
                value={subjTitle}
                onChange={(e) => setSubjTitle(e.target.value)}
                placeholder="Data Structures & Algorithms"
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={createSubject.isPending}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-fg hover:bg-primary-hover"
            >
              Add Subject
            </button>
          </form>

          <ul className="divide-y divide-border text-sm">
            {subjects.map((subj) => (
              <li key={subj.id} className="py-2.5 flex items-center justify-between gap-4">
                <div>
                  <span className="font-mono text-xs text-text-muted mr-2">
                    {subj.courseCode} · {subj.semesterCode} · {subj.code}
                  </span>
                  <span className="font-medium">{subj.title}</span>
                </div>
                <StatusBadge tone={subj.isArchived ? "neutral" : "success"}>
                  {subj.isArchived ? "Archived" : "Active"}
                </StatusBadge>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {activeTab === "assignments" ? (
        <section className="rounded-xl border border-border bg-surface p-5 shadow-sm space-y-5">
          <form
            onSubmit={submitAssignment}
            className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end"
          >
            <div>
              <label
                htmlFor="assign-teacher"
                className="block text-xs font-medium text-text-muted mb-1"
              >
                Teacher
              </label>
              <select
                id="assign-teacher"
                required
                value={assignTeacherId}
                onChange={(e) => setAssignTeacherId(e.target.value)}
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
              >
                <option value="">Select teacher...</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.displayName} ({t.email})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="assign-subject"
                className="block text-xs font-medium text-text-muted mb-1"
              >
                Subject
              </label>
              <select
                id="assign-subject"
                required
                value={assignSubjectId}
                onChange={(e) => setAssignSubjectId(e.target.value)}
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
              >
                <option value="">Select subject...</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.courseCode} / {s.semesterCode} / {s.code} — {s.title}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={createAssignment.isPending}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-fg hover:bg-primary-hover"
            >
              Assign Teacher
            </button>
          </form>

          <ul className="divide-y divide-border text-sm">
            {(assignmentsQuery.data?.items ?? []).map((a) => (
              <li key={a.id} className="py-2.5 flex items-center justify-between gap-4">
                <div>
                  <span className="font-medium">{a.teacherDisplayName}</span>{" "}
                  <span className="text-text-muted">
                    → {a.courseCode} / {a.subjectCode} ({a.subjectTitle})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => removeAssignment.mutate(a.id)}
                  className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-surface-elevated"
                >
                  Unassign
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {activeTab === "enrollments" ? (
        <section className="rounded-xl border border-border bg-surface p-5 shadow-sm space-y-5">
          <form
            onSubmit={submitEnrollment}
            className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label
                htmlFor="enroll-student"
                className="block text-xs font-medium text-text-muted mb-1"
              >
                Student
              </label>
              <select
                id="enroll-student"
                required
                value={enrollStudentId}
                onChange={(e) => setEnrollStudentId(e.target.value)}
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
              >
                <option value="">Select student...</option>
                {students.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.displayName} ({st.email})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="enroll-semester"
                className="block text-xs font-medium text-text-muted mb-1"
              >
                Semester
              </label>
              <select
                id="enroll-semester"
                required
                value={enrollSemesterId}
                onChange={(e) => {
                  setEnrollSemesterId(e.target.value);
                  setEnrollSubjectId("");
                }}
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
              >
                <option value="">Select semester...</option>
                {semesters.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.courseCode} / {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="enroll-subject"
                className="block text-xs font-medium text-text-muted mb-1"
              >
                Subject (optional — blank for full semester)
              </label>
              <select
                id="enroll-subject"
                value={enrollSubjectId}
                onChange={(e) => setEnrollSubjectId(e.target.value)}
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
              >
                <option value="">All subjects in semester</option>
                {subjects
                  .filter((subj) => !enrollSemesterId || subj.semesterId === enrollSemesterId)
                  .map((subj) => (
                    <option key={subj.id} value={subj.id}>
                      {subj.code} — {subj.title}
                    </option>
                  ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={createEnrollment.isPending}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-fg hover:bg-primary-hover"
            >
              Enroll Student
            </button>
          </form>

          <ul className="divide-y divide-border text-sm">
            {(enrollmentsQuery.data?.items ?? []).map((en) => (
              <li key={en.id} className="py-2.5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="font-medium">{en.studentDisplayName}</span>{" "}
                  <span className="text-text-muted">
                    — {en.courseCode} / {en.semesterCode}{" "}
                    {en.subjectCode ? `/ ${en.subjectCode}` : "(All semester subjects)"}
                  </span>
                </div>
                <select
                  aria-label={`Enrollment status for ${en.studentDisplayName}`}
                  value={en.status}
                  onChange={(e) =>
                    updateEnrollmentStatus.mutate({
                      id: en.id,
                      status: e.target.value as EnrollmentStatus,
                    })
                  }
                  className="rounded-md border border-border bg-surface px-2.5 py-1 text-xs"
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="COMPLETED">COMPLETED</option>
                  <option value="DROPPED">DROPPED</option>
                </select>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
