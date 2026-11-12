import type { UserRole } from "@slate/contracts";
import type { ReactNode } from "react";
import { useAuth } from "../lib/use-auth";

/**
 * Presentation-only navigation/UI gate. All real authorization checks occur server-side.
 */
export function RoleGate({
  allow,
  children,
  fallback = null,
}: {
  allow: readonly UserRole[];
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { session } = useAuth();
  if (!session || !allow.includes(session.user.role)) {
    return <>{fallback}</>;
  }
  return <>{children}</>;
}
