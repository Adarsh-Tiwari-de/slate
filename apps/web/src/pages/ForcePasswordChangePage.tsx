import { ChangePasswordRequestSchema } from "@slate/contracts";
import { KeyRound } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ApiClientError } from "../lib/api-client";
import { useAuth } from "../lib/use-auth";

export function ForcePasswordChangePage() {
  const { session, changePassword, logout, isChangingPassword, isLoggingOut } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});

    if (newPassword !== confirmPassword) {
      setFieldErrors({ confirmPassword: "Passwords do not match." });
      setFormError("Please fix the highlighted fields.");
      return;
    }

    const parsed = ChangePasswordRequestSchema.safeParse({
      currentPassword,
      newPassword,
    });

    if (!parsed.success) {
      const nextFields: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "_root");
        if (!nextFields[key]) {
          nextFields[key] = issue.message;
        }
      }
      setFieldErrors(nextFields);
      setFormError("Please fix the highlighted fields.");
      return;
    }

    try {
      await changePassword(parsed.data);
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.fields) {
          setFieldErrors(error.fields);
        }
        setFormError(error.message);
      } else {
        setFormError("Failed to update password. Please try again.");
      }
    }
  }

  return (
    <div className="min-h-screen bg-bg text-text flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl border border-border bg-surface p-6 sm:p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-5">
          <div className="h-10 w-10 rounded-lg bg-warning-bg text-warning flex items-center justify-center">
            <KeyRound className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-semibold">Password change required</h1>
            <p className="text-sm text-text-muted">
              Signed in as {session?.user.email}. Set a new password before continuing.
            </p>
          </div>
        </div>

        {formError ? (
          <div
            role="alert"
            className="mb-4 rounded-md border border-danger/30 bg-danger-bg px-3.5 py-2.5 text-sm text-danger"
          >
            {formError}
          </div>
        ) : null}

        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
          <div>
            <label htmlFor="force-current-password" className="block text-sm font-medium mb-1">
              Current or temporary password
            </label>
            <input
              id="force-current-password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              aria-invalid={Boolean(fieldErrors.currentPassword)}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
            {fieldErrors.currentPassword ? (
              <p className="mt-1 text-xs text-danger">{fieldErrors.currentPassword}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="force-new-password" className="block text-sm font-medium mb-1">
              New password (at least 12 characters)
            </label>
            <input
              id="force-new-password"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              aria-invalid={Boolean(fieldErrors.newPassword)}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
            {fieldErrors.newPassword ? (
              <p className="mt-1 text-xs text-danger">{fieldErrors.newPassword}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="force-confirm-password" className="block text-sm font-medium mb-1">
              Confirm new password
            </label>
            <input
              id="force-confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              aria-invalid={Boolean(fieldErrors.confirmPassword)}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
            {fieldErrors.confirmPassword ? (
              <p className="mt-1 text-xs text-danger">{fieldErrors.confirmPassword}</p>
            ) : null}
          </div>

          <div className="flex items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={isChangingPassword}
              className="flex-1 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-fg hover:bg-primary-hover disabled:opacity-60"
            >
              {isChangingPassword ? "Updating..." : "Update password"}
            </button>
            <button
              type="button"
              disabled={isLoggingOut}
              onClick={() => void logout()}
              className="rounded-md border border-border px-3 py-2 text-sm font-medium text-text hover:bg-surface-elevated"
            >
              Sign out
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
