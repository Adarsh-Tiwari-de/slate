import type { UserRole } from "@slate/contracts";
import type { ActorScopeContext, LecturePolicyTarget, PolicyActor } from "./types.js";

/**
 * Verifies an actor is active and not locked behind a forced password change.
 * Auth-specific endpoints (me/logout/change-password) do not use this gate.
 */
export function isActorOperational(actor: PolicyActor): boolean {
  return actor.status !== "DISABLED" && !actor.mustChangePassword;
}

export function hasAllowedRole(actor: PolicyActor, allowedRoles: readonly UserRole[]): boolean {
  return isActorOperational(actor) && allowedRoles.includes(actor.role);
}

export function canAccessAdminArea(actor: PolicyActor): boolean {
  return isActorOperational(actor) && actor.role === "ADMIN";
}

export function canManageUsers(actor: PolicyActor): boolean {
  return canAccessAdminArea(actor);
}

export function canManageAcademics(actor: PolicyActor): boolean {
  return canAccessAdminArea(actor);
}

export function canConfigureProviders(actor: PolicyActor): boolean {
  return canAccessAdminArea(actor);
}

export function canViewAuditLogs(actor: PolicyActor): boolean {
  return canAccessAdminArea(actor);
}

export function canViewSystemHealth(actor: PolicyActor): boolean {
  return canAccessAdminArea(actor);
}

export function canUploadLecture(actor: PolicyActor, context: ActorScopeContext = {}): boolean {
  if (!isActorOperational(actor)) {
    return false;
  }
  if (actor.role === "STUDENT") {
    return false;
  }
  if (actor.role === "ADMIN") {
    return context.canAdminUploadForSupport ?? true;
  }
  return Boolean(context.isAssignedToLectureScope);
}

export function canViewLecture(
  actor: PolicyActor,
  lecture: LecturePolicyTarget,
  context: ActorScopeContext = {},
): boolean {
  if (!isActorOperational(actor)) {
    return false;
  }
  if (lecture.publicationStatus === "TRASHED" || lecture.deletedAt !== null) {
    return false;
  }
  if (actor.role === "ADMIN") {
    return true;
  }
  if (actor.role === "TEACHER") {
    if (lecture.ownerTeacherId === actor.id) {
      return true;
    }
    return Boolean(context.isAssignedToLectureScope);
  }
  return lecture.publicationStatus === "PUBLISHED" && Boolean(context.isEnrolledInLectureScope);
}

export function canEditLectureContent(
  actor: PolicyActor,
  lecture: LecturePolicyTarget,
  context: ActorScopeContext = {},
): boolean {
  if (!isActorOperational(actor)) {
    return false;
  }
  if (lecture.publicationStatus === "TRASHED" || lecture.deletedAt !== null) {
    return false;
  }
  if (actor.role === "STUDENT") {
    return false;
  }
  if (actor.role === "ADMIN") {
    return true;
  }
  return lecture.ownerTeacherId === actor.id || Boolean(context.isAssignedToLectureScope);
}

export function canPublishLecture(
  actor: PolicyActor,
  lecture: LecturePolicyTarget,
  context: ActorScopeContext = {},
): boolean {
  if (!canEditLectureContent(actor, lecture, context)) {
    return false;
  }
  return lecture.processingStatus === "REVIEW_REQUIRED" || lecture.processingStatus === "COMPLETED";
}

export function canUnpublishLecture(
  actor: PolicyActor,
  lecture: LecturePolicyTarget,
  context: ActorScopeContext = {},
): boolean {
  return canEditLectureContent(actor, lecture, context);
}

export function canPreviewLecture(
  actor: PolicyActor,
  lecture: LecturePolicyTarget,
  context: ActorScopeContext = {},
): boolean {
  return canEditLectureContent(actor, lecture, context);
}

export function canManageShareLinks(
  actor: PolicyActor,
  lecture: LecturePolicyTarget,
  action: "CREATE" | "LIST" | "REVOKE",
): boolean {
  if (!isActorOperational(actor)) {
    return false;
  }
  if (actor.role === "STUDENT") {
    return false;
  }
  if (actor.role === "TEACHER" && lecture.ownerTeacherId !== actor.id) {
    return false;
  }
  if (action === "CREATE") {
    return lecture.publicationStatus === "PUBLISHED" && lecture.deletedAt === null;
  }
  return true;
}

export function canTrashLecture(actor: PolicyActor, lecture: LecturePolicyTarget): boolean {
  if (!isActorOperational(actor)) {
    return false;
  }
  if (lecture.publicationStatus === "TRASHED" || lecture.deletedAt !== null) {
    return false;
  }
  if (actor.role === "ADMIN") {
    return true;
  }
  return actor.role === "TEACHER" && lecture.ownerTeacherId === actor.id;
}

export function canRestoreLecture(actor: PolicyActor, lecture: LecturePolicyTarget): boolean {
  if (!isActorOperational(actor)) {
    return false;
  }
  if (lecture.publicationStatus !== "TRASHED" && lecture.deletedAt === null) {
    return false;
  }
  if (actor.role === "ADMIN") {
    return true;
  }
  return actor.role === "TEACHER" && lecture.ownerTeacherId === actor.id;
}

export function canPurgeLecture(
  actor: PolicyActor,
  lecture: LecturePolicyTarget,
  now: Date,
): boolean {
  if (!canAccessAdminArea(actor)) {
    return false;
  }
  if (lecture.publicationStatus !== "TRASHED" || lecture.purgeAfter === null) {
    return false;
  }
  return now.getTime() >= lecture.purgeAfter.getTime();
}
