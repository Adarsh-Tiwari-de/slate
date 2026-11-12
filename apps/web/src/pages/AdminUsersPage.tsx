import type { AdminUserDto, UserRole, UserStatus } from "@slate/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest, type ApiClientError } from "../lib/api-client";
import { useAuth } from "../lib/use-auth";

const ROLE_TONES: Record<UserRole, "info" | "success" | "neutral"> = {
  ADMIN: "info",
  TEACHER: "success",
  STUDENT: "neutral",
};

const STATUS_TONES: Record<UserStatus, "success" | "warning" | "danger"> = {
  ACTIVE: "success",
  INVITED: "warning",
  DISABLED: "danger",
};

export function AdminUsersPage() {
  const { session } = useAuth();
  const queryClient = useQueryClient();

  const [roleFilter, setRoleFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [searchFilter, setSearchFilter] = useState<string>("");

  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [role, setRole] = useState<UserRole>("TEACHER");
  const [status, setStatus] = useState<"INVITED" | "ACTIVE">("INVITED");
  const [temporaryPassword, setTemporaryPassword] = useState("");
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [resetTarget, setResetTarget] = useState<AdminUserDto | null>(null);
  const [resetPasswordInput, setResetPasswordInput] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  const usersQuery = useQuery<{ items: AdminUserDto[] }, ApiClientError>({
    queryKey: ["admin", "users", roleFilter, statusFilter, searchFilter],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (roleFilter) params.set("role", roleFilter);
      if (statusFilter) params.set("status", statusFilter);
      if (searchFilter.trim()) params.set("search", searchFilter.trim());
      const qs = params.toString();
      return apiRequest<{ items: AdminUserDto[] }>(`/api/v1/admin/users${qs ? `?${qs}` : ""}`, {
        signal,
      });
    },
    retry: false,
  });

  const createMutation = useMutation<
    AdminUserDto,
    ApiClientError,
    {
      email: string;
      displayName: string;
      role: UserRole;
      status: "INVITED" | "ACTIVE";
      temporaryPassword: string;
    }
  >({
    mutationFn: (payload) =>
      apiRequest<AdminUserDto>("/api/v1/admin/users", {
        method: "POST",
        body: payload,
      }),
    onSuccess: (created) => {
      setEmail("");
      setDisplayName("");
      setTemporaryPassword("");
      setFormError(null);
      setFormMessage(`Created ${created.role.toLowerCase()} account for ${created.email}.`);
      void queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
    },
    onError: (err) => {
      setFormMessage(null);
      setFormError(err.message);
    },
  });

  const toggleStatusMutation = useMutation<
    AdminUserDto,
    ApiClientError,
    { userId: string; nextStatus: UserStatus }
  >({
    mutationFn: ({ userId, nextStatus }) =>
      apiRequest<AdminUserDto>(`/api/v1/admin/users/${userId}`, {
        method: "PATCH",
        body: { status: nextStatus },
      }),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
    },
    onError: (err) => {
      setActionError(err.message);
    },
  });

  const resetPasswordMutation = useMutation<
    AdminUserDto,
    ApiClientError,
    { userId: string; temporaryPassword: string }
  >({
    mutationFn: ({ userId, temporaryPassword: nextTemp }) =>
      apiRequest<AdminUserDto>(`/api/v1/admin/users/${userId}/reset-password`, {
        method: "POST",
        body: { temporaryPassword: nextTemp },
      }),
    onSuccess: (updated) => {
      setResetTarget(null);
      setResetPasswordInput("");
      setActionError(null);
      setFormMessage(`Reset temporary password for ${updated.email}. Existing sessions revoked.`);
      void queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
    },
    onError: (err) => {
      setActionError(err.message);
    },
  });

  function handleCreateSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setFormMessage(null);
    createMutation.mutate({
      email: email.trim(),
      displayName: displayName.trim(),
      role,
      status,
      temporaryPassword,
    });
  }

  function handleResetSubmit(event: FormEvent) {
    event.preventDefault();
    if (!resetTarget) return;
    resetPasswordMutation.mutate({
      userId: resetTarget.id,
      temporaryPassword: resetPasswordInput,
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Users &amp; Passwords</h1>
        <p className="text-sm text-text-muted mt-1">
          Create teacher and student accounts, manage access status, and issue temporary password
          resets.
        </p>
      </div>

      <section
        aria-labelledby="create-user-heading"
        className="rounded-xl border border-border bg-surface p-5 shadow-sm"
      >
        <h2 id="create-user-heading" className="text-base font-semibold mb-4">
          Provision new account
        </h2>

        {formError ? (
          <div
            role="alert"
            className="mb-4 rounded-md border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger"
          >
            {formError}
          </div>
        ) : null}

        {formMessage ? (
          <div
            role="status"
            className="mb-4 rounded-md border border-success/30 bg-success-bg px-3 py-2 text-sm text-success"
          >
            {formMessage}
          </div>
        ) : null}

        <form
          onSubmit={handleCreateSubmit}
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3"
        >
          <div>
            <label
              htmlFor="new-user-name"
              className="block text-xs font-medium text-text-muted mb-1"
            >
              Full name
            </label>
            <input
              id="new-user-name"
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Dr. Meera Iyer"
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="new-user-email"
              className="block text-xs font-medium text-text-muted mb-1"
            >
              Institutional email
            </label>
            <input
              id="new-user-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="meera@institution.edu"
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="new-user-role"
              className="block text-xs font-medium text-text-muted mb-1"
            >
              Role
            </label>
            <select
              id="new-user-role"
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            >
              <option value="TEACHER">Teacher</option>
              <option value="STUDENT">Student</option>
              <option value="ADMIN">Admin</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="new-user-status"
              className="block text-xs font-medium text-text-muted mb-1"
            >
              Initial status
            </label>
            <select
              id="new-user-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as "INVITED" | "ACTIVE")}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            >
              <option value="INVITED">Invited</option>
              <option value="ACTIVE">Active</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="new-user-password"
              className="block text-xs font-medium text-text-muted mb-1"
            >
              Temporary password
            </label>
            <input
              id="new-user-password"
              type="password"
              required
              minLength={12}
              value={temporaryPassword}
              onChange={(e) => setTemporaryPassword(e.target.value)}
              placeholder="Min 12 characters"
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
          </div>
          <div className="md:col-span-2 lg:col-span-5 flex items-center justify-between pt-1">
            <p className="text-xs text-text-muted">
              New accounts require a password change upon first sign-in.
            </p>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-fg hover:bg-primary-hover disabled:opacity-60"
            >
              {createMutation.isPending ? "Creating..." : "Create User"}
            </button>
          </div>
        </form>
      </section>

      <section
        aria-labelledby="users-directory-heading"
        className="rounded-xl border border-border bg-surface p-5 shadow-sm space-y-4"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="users-directory-heading" className="text-base font-semibold">
            Account directory
          </h2>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filter by role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm"
            >
              <option value="">All roles</option>
              <option value="TEACHER">Teacher</option>
              <option value="STUDENT">Student</option>
              <option value="ADMIN">Admin</option>
            </select>
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm"
            >
              <option value="">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="INVITED">Invited</option>
              <option value="DISABLED">Disabled</option>
            </select>
            <input
              type="search"
              aria-label="Search users"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder="Search name or email..."
              className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        {actionError ? (
          <div
            role="alert"
            className="rounded-md border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger"
          >
            {actionError}
          </div>
        ) : null}

        {resetTarget ? (
          <form
            onSubmit={handleResetSubmit}
            className="rounded-lg border border-border bg-surface-elevated p-4 flex flex-wrap items-end gap-3"
          >
            <div className="flex-1 min-w-52">
              <label
                htmlFor="reset-password-input"
                className="block text-xs font-medium text-text-muted mb-1"
              >
                New temporary password for {resetTarget.email}
              </label>
              <input
                id="reset-password-input"
                type="password"
                required
                minLength={12}
                value={resetPasswordInput}
                onChange={(e) => setResetPasswordInput(e.target.value)}
                placeholder="Min 12 characters"
                className="w-full rounded-md border border-border bg-surface px-3 py-1.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={resetPasswordMutation.isPending}
              className="rounded-md bg-primary px-3.5 py-1.5 text-sm font-medium text-primary-fg hover:bg-primary-hover"
            >
              Confirm Reset
            </button>
            <button
              type="button"
              onClick={() => {
                setResetTarget(null);
                setResetPasswordInput("");
              }}
              className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm"
            >
              Cancel
            </button>
          </form>
        ) : null}

        {usersQuery.isLoading ? (
          <p className="text-sm text-text-muted">Loading users...</p>
        ) : usersQuery.isError ? (
          <p role="alert" className="text-sm text-danger">
            {usersQuery.error.message}
          </p>
        ) : !usersQuery.data || usersQuery.data.items.length === 0 ? (
          <p className="text-sm text-text-muted">No users match the current filter.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs uppercase text-text-muted">
                <tr>
                  <th className="py-2 pr-4">User</th>
                  <th className="py-2 pr-4">Role</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Password</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {usersQuery.data.items.map((item) => {
                  const isSelf = session?.user.id === item.id;
                  const nextStatus: UserStatus = item.status === "DISABLED" ? "ACTIVE" : "DISABLED";
                  return (
                    <tr key={item.id}>
                      <td className="py-2.5 pr-4">
                        <div className="font-medium text-text">{item.displayName}</div>
                        <div className="text-xs text-text-muted">{item.email}</div>
                      </td>
                      <td className="py-2.5 pr-4">
                        <StatusBadge tone={ROLE_TONES[item.role]}>{item.role}</StatusBadge>
                      </td>
                      <td className="py-2.5 pr-4">
                        <StatusBadge tone={STATUS_TONES[item.status]}>{item.status}</StatusBadge>
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-text-muted">
                        {item.mustChangePassword ? "Rotation required" : "Configured"}
                      </td>
                      <td className="py-2.5 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setResetTarget(item);
                            setResetPasswordInput("");
                            setActionError(null);
                          }}
                          className="rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-surface-elevated"
                        >
                          Reset Password
                        </button>
                        {!isSelf ? (
                          <button
                            type="button"
                            disabled={toggleStatusMutation.isPending}
                            onClick={() =>
                              toggleStatusMutation.mutate({ userId: item.id, nextStatus })
                            }
                            className="rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-surface-elevated"
                          >
                            {item.status === "DISABLED" ? "Re-enable" : "Disable"}
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
