import type { UserRole, UserStatus } from "@slate/contracts";

export interface AuthenticatedUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  mustChangePassword: boolean;
  lastLoginAt: Date | null;
}

export interface AuthenticatedContext {
  sessionId: string;
  csrfTokenHash: string;
  user: AuthenticatedUser;
}

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      auth?: AuthenticatedContext;
    }
  }
}
