import { ChangePasswordRequestSchema } from "@slate/contracts";
import { useState, type FormEvent } from "react";
import { StatusBadge } from "../components/StatusBadge";
import { ApiClientError } from "../lib/api-client";
import { useAuth } from "../lib/use-auth";

export function ProfilePage() {
  const { session, changePassword, isChangingPassword } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [statusMessage, setStatusMessage] = useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  if (!session) {
    return null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatusMessage(null);
    setFieldErrors({});

    if (newPassword !== confirmPassword) {
      setFieldErrors({ confirmPassword: "Passwords do not match." });
      setStatusMessage({ tone: "danger", text: "Please fix the highlighted fields." });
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
      setStatusMessage({ tone: "danger", text: "Please fix the highlighted fields." });
      return;
    }

    try {
      await changePassword(parsed.data);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setStatusMessage({
        tone: "success",
        text: "Password updated and prior sessions rotated.",
      });
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.fields) {
          setFieldErrors(error.fields);
        }
        setStatusMessage({ tone: "danger", text: error.message });
      } else {
        setStatusMessage({ tone: "danger", text: "Unable to change password." });
      }
    }
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Profile &amp; security</h1>
        <p className="text-sm text-text-muted mt-1">Manage your Slate account credentials.</p>
      </div>

      <section className="rounded-xl border border-border bg-surface p-5 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Account details</h2>
          <StatusBadge tone="info">{session.user.role}</StatusBadge>
        </div>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-text-muted">Display name</dt>
            <dd className="font-medium">{session.user.displayName}</dd>
          </div>
          <div>
            <dt className="text-text-muted">Email</dt>
            <dd className="font-medium">{session.user.email}</dd>
          </div>
          <div>
            <dt className="text-text-muted">Account status</dt>
            <dd className="font-medium">{session.user.status}</dd>
          </div>
          <div>
            <dt className="text-text-muted">Last sign-in</dt>
            <dd className="font-medium">
              {session.user.lastLoginAt
                ? new Date(session.user.lastLoginAt).toLocaleString()
                : "Current session"}
            </dd>
          </div>
        </dl>
      </section>

      <section className="rounded-xl border border-border bg-surface p-5 shadow-sm">
        <h2 className="text-base font-semibold mb-4">Change password</h2>

        {statusMessage ? (
          <div
            role="alert"
            className={`mb-4 rounded-md border px-3.5 py-2.5 text-sm ${
              statusMessage.tone === "success"
                ? "border-success/30 bg-success-bg text-success"
                : "border-danger/30 bg-danger-bg text-danger"
            }`}
          >
            {statusMessage.text}
          </div>
        ) : null}

        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
          <div>
            <label htmlFor="profile-current-pw" className="block text-sm font-medium mb-1">
              Current password
            </label>
            <input
              id="profile-current-pw"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
            {fieldErrors.currentPassword ? (
              <p className="mt-1 text-xs text-danger">{fieldErrors.currentPassword}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="profile-new-pw" className="block text-sm font-medium mb-1">
              New password (minimum 12 characters)
            </label>
            <input
              id="profile-new-pw"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
            {fieldErrors.newPassword ? (
              <p className="mt-1 text-xs text-danger">{fieldErrors.newPassword}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="profile-confirm-pw" className="block text-sm font-medium mb-1">
              Confirm new password
            </label>
            <input
              id="profile-confirm-pw"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
            {fieldErrors.confirmPassword ? (
              <p className="mt-1 text-xs text-danger">{fieldErrors.confirmPassword}</p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={isChangingPassword}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-fg hover:bg-primary-hover disabled:opacity-60"
          >
            {isChangingPassword ? "Saving..." : "Save new password"}
          </button>
        </form>
      </section>
    </div>
  );
}
