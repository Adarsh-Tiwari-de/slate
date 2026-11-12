import type {
  AuthPermissions,
  LectureProcessingStatus,
  LecturePublicationStatus,
  UserRole,
  UserStatus,
} from "@slate/contracts";

export interface PolicyActor {
  id: string;
  role: UserRole;
  status: UserStatus;
  mustChangePassword: boolean;
}

export interface LecturePolicyTarget {
  id: string;
  ownerTeacherId: string;
  subjectId: string;
  courseId: string;
  semesterId: string;
  processingStatus: LectureProcessingStatus;
  publicationStatus: LecturePublicationStatus;
  deletedAt: Date | null;
  purgeAfter: Date | null;
}

export interface ActorScopeContext {
  isAssignedToLectureScope?: boolean;
  isEnrolledInLectureScope?: boolean;
  canAdminUploadForSupport?: boolean;
}

export function deriveUiPermissions(role: UserRole): AuthPermissions {
  return {
    canAccessAdmin: role === "ADMIN",
    canUploadLectures: role === "TEACHER" || role === "ADMIN",
    canManageUsers: role === "ADMIN",
    canManageAcademics: role === "ADMIN",
    canConfigureProviders: role === "ADMIN",
    canViewAuditLogs: role === "ADMIN",
    canAccessRecycleBin: role === "TEACHER" || role === "ADMIN",
  };
}
