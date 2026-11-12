import type { AuthSessionData, ChangePasswordRequest, LoginRequest } from "@slate/contracts";
import { createContext, useContext } from "react";
import type { ApiClientError } from "./api-client";

export interface AuthContextValue {
  session: AuthSessionData | null;
  isLoading: boolean;
  error: ApiClientError | null;
  login: (payload: LoginRequest) => Promise<AuthSessionData>;
  logout: () => Promise<void>;
  changePassword: (payload: ChangePasswordRequest) => Promise<AuthSessionData>;
  isLoggingIn: boolean;
  isLoggingOut: boolean;
  isChangingPassword: boolean;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }
  return ctx;
}
