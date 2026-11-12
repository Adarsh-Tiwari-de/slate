import type { AuthSessionData, ChangePasswordRequest, LoginRequest } from "@slate/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";
import { apiRequest, ApiClientError, setInMemoryCsrfToken } from "./api-client";
import { AuthContext } from "./use-auth";

const AUTH_QUERY_KEY = ["auth", "session"] as const;

async function fetchCurrentSession(): Promise<AuthSessionData | null> {
  try {
    const data = await apiRequest<AuthSessionData>("/api/v1/auth/me");
    setInMemoryCsrfToken(data.csrfToken);
    return data;
  } catch (error) {
    if (error instanceof ApiClientError && error.statusCode === 401) {
      setInMemoryCsrfToken(null);
      return null;
    }
    throw error;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const sessionQuery = useQuery<AuthSessionData | null, ApiClientError>({
    queryKey: AUTH_QUERY_KEY,
    queryFn: fetchCurrentSession,
    retry: false,
    staleTime: 60_000,
  });

  useEffect(() => {
    setInMemoryCsrfToken(sessionQuery.data?.csrfToken ?? null);
  }, [sessionQuery.data]);

  const loginMutation = useMutation<AuthSessionData, ApiClientError, LoginRequest>({
    mutationFn: async (payload) => {
      const data = await apiRequest<AuthSessionData>("/api/v1/auth/login", {
        method: "POST",
        body: payload,
      });
      setInMemoryCsrfToken(data.csrfToken);
      return data;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(AUTH_QUERY_KEY, data);
    },
  });

  const logoutMutation = useMutation<void, ApiClientError, void>({
    mutationFn: async () => {
      await apiRequest<void>("/api/v1/auth/logout", {
        method: "POST",
      });
    },
    onSettled: () => {
      setInMemoryCsrfToken(null);
      queryClient.setQueryData(AUTH_QUERY_KEY, null);
      void queryClient.clear();
    },
  });

  const changePasswordMutation = useMutation<
    AuthSessionData,
    ApiClientError,
    ChangePasswordRequest
  >({
    mutationFn: async (payload) => {
      const data = await apiRequest<AuthSessionData>("/api/v1/auth/change-password", {
        method: "POST",
        body: payload,
      });
      setInMemoryCsrfToken(data.csrfToken);
      return data;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(AUTH_QUERY_KEY, data);
    },
  });

  return (
    <AuthContext.Provider
      value={{
        session: sessionQuery.data ?? null,
        isLoading: sessionQuery.isLoading,
        error: sessionQuery.error ?? null,
        login: loginMutation.mutateAsync,
        logout: async () => {
          await logoutMutation.mutateAsync();
        },
        changePassword: changePasswordMutation.mutateAsync,
        isLoggingIn: loginMutation.isPending,
        isLoggingOut: logoutMutation.isPending,
        isChangingPassword: changePasswordMutation.isPending,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
