import { describe, expect, it } from "vitest";
import {
  canAccessAdminArea,
  canEditLectureContent,
  canManageShareLinks,
  canPublishLecture,
  canPurgeLecture,
  canRestoreLecture,
  canTransitionProcessingStatus,
  canTrashLecture,
  canUploadLecture,
  canViewLecture,
  computePurgeAfterDate,
  resolveRestoredPublicationStatus,
  type LecturePolicyTarget,
  type PolicyActor,
} from "./index.js";

const admin: PolicyActor = {
  id: "00000000-0000-4000-8000-000000000001",
  role: "ADMIN",
  status: "ACTIVE",
  mustChangePassword: false,
};

const ownerTeacher: PolicyActor = {
  id: "00000000-0000-4000-8000-000000000002",
  role: "TEACHER",
  status: "ACTIVE",
  mustChangePassword: false,
};

const otherTeacher: PolicyActor = {
  id: "00000000-0000-4000-8000-000000000003",
  role: "TEACHER",
  status: "ACTIVE",
  mustChangePassword: false,
};

const student: PolicyActor = {
  id: "00000000-0000-4000-8000-000000000004",
  role: "STUDENT",
  status: "ACTIVE",
  mustChangePassword: false,
};

const draftLecture: LecturePolicyTarget = {
  id: "10000000-0000-4000-8000-000000000001",
  ownerTeacherId: ownerTeacher.id,
  subjectId: "20000000-0000-4000-8000-000000000001",
  courseId: "30000000-0000-4000-8000-000000000001",
  semesterId: "40000000-0000-4000-8000-000000000001",
  processingStatus: "REVIEW_REQUIRED",
  publicationStatus: "DRAFT",
  deletedAt: null,
  purgeAfter: null,
};

const publishedLecture: LecturePolicyTarget = {
  ...draftLecture,
  processingStatus: "COMPLETED",
  publicationStatus: "PUBLISHED",
};

describe("@slate/domain policies", () => {
  it("enforces Admin-only administrative privileges", () => {
    expect(canAccessAdminArea(admin)).toBe(true);
    expect(canAccessAdminArea(ownerTeacher)).toBe(false);
    expect(canAccessAdminArea(student)).toBe(false);
  });

  it("blocks disabled users and users pending password change", () => {
    expect(canAccessAdminArea({ ...admin, status: "DISABLED" })).toBe(false);
    expect(canAccessAdminArea({ ...admin, mustChangePassword: true })).toBe(false);
    expect(
      canViewLecture({ ...student, mustChangePassword: true }, publishedLecture, {
        isEnrolledInLectureScope: true,
      }),
    ).toBe(false);
  });

  it("forbids students from uploading, viewing drafts, editing, publishing, trashing, or sharing", () => {
    expect(canUploadLecture(student, { isAssignedToLectureScope: true })).toBe(false);
    expect(canViewLecture(student, draftLecture, { isEnrolledInLectureScope: true })).toBe(false);
    expect(canViewLecture(student, publishedLecture, { isEnrolledInLectureScope: false })).toBe(
      false,
    );
    expect(canViewLecture(student, publishedLecture, { isEnrolledInLectureScope: true })).toBe(
      true,
    );
    expect(canEditLectureContent(student, publishedLecture)).toBe(false);
    expect(canPublishLecture(student, draftLecture)).toBe(false);
    expect(canTrashLecture(student, publishedLecture)).toBe(false);
    expect(canManageShareLinks(student, publishedLecture, "CREATE")).toBe(false);
  });

  it("isolates teacher drafts from unassigned teachers", () => {
    expect(canViewLecture(ownerTeacher, draftLecture)).toBe(true);
    expect(canViewLecture(otherTeacher, draftLecture, { isAssignedToLectureScope: false })).toBe(
      false,
    );
    expect(canViewLecture(otherTeacher, draftLecture, { isAssignedToLectureScope: true })).toBe(
      true,
    );
    expect(canEditLectureContent(otherTeacher, draftLecture)).toBe(false);
    expect(canManageShareLinks(otherTeacher, publishedLecture, "CREATE")).toBe(false);
    expect(canManageShareLinks(ownerTeacher, publishedLecture, "CREATE")).toBe(true);
    expect(canManageShareLinks(ownerTeacher, draftLecture, "CREATE")).toBe(false);
  });

  it("allows only Admin or original owner teacher to restore trashed lectures and enforces 30-day purge", () => {
    const deletedAt = new Date("2026-11-01T00:00:00.000Z");
    const purgeAfter = computePurgeAfterDate(deletedAt, 30);
    const trashedLecture: LecturePolicyTarget = {
      ...publishedLecture,
      publicationStatus: "TRASHED",
      deletedAt,
      purgeAfter,
    };

    expect(canRestoreLecture(ownerTeacher, trashedLecture)).toBe(true);
    expect(canRestoreLecture(admin, trashedLecture)).toBe(true);
    expect(canRestoreLecture(otherTeacher, trashedLecture)).toBe(false);
    expect(canRestoreLecture(student, trashedLecture)).toBe(false);
    expect(canViewLecture(student, trashedLecture, { isEnrolledInLectureScope: true })).toBe(false);

    const day29 = new Date("2026-11-30T23:59:59.000Z");
    const day30 = new Date("2026-12-01T00:00:00.000Z");
    expect(canPurgeLecture(admin, trashedLecture, day29)).toBe(false);
    expect(canPurgeLecture(ownerTeacher, trashedLecture, day30)).toBe(false);
    expect(canPurgeLecture(admin, trashedLecture, day30)).toBe(true);
  });

  it("validates processing transitions and restore status", () => {
    expect(canTransitionProcessingStatus("QUEUED", "PREPROCESSING")).toBe(true);
    expect(canTransitionProcessingStatus("QUEUED", "COMPLETED")).toBe(false);
    expect(canTransitionProcessingStatus("FAILED", "QUEUED")).toBe(true);
    expect(resolveRestoredPublicationStatus("PUBLISHED")).toBe("PUBLISHED");
    expect(resolveRestoredPublicationStatus("TRASHED")).toBe("DRAFT");
  });
});
