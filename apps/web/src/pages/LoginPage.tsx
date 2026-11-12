import { LoginRequestSchema } from "@slate/contracts";
import { Eye, EyeOff, Lock } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ApiClientError } from "../lib/api-client";
import { useAuth } from "../lib/use-auth";

export function LoginPage() {
  const { login, isLoggingIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const parsed = LoginRequestSchema.safeParse({ email, password });
    if (!parsed.success) {
      const nextFields: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "_root");
        if (!nextFields[key]) {
          nextFields[key] = issue.message;
        }
      }
      setFieldErrors(nextFields);
      setFormError("Please fix the highlighted fields and try again.");
      return;
    }

    try {
      await login(parsed.data);
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.fields) {
          setFieldErrors(error.fields);
        }
        setFormError(error.message);
      } else {
        setFormError("Sign-in failed. Please try again.");
      }
    }
  }

  return (
    <div className="min-h-screen bg-bg text-text flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl border border-border bg-surface p-6 sm:p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-10 w-10 rounded-lg bg-primary text-primary-fg flex items-center justify-center">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Sign in to Slate</h1>
            <p className="text-sm text-text-muted">
              Institutional lecture transcripts &amp; study notes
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
            <label htmlFor="login-email" className="block text-sm font-medium mb-1.5">
              Institutional email
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? "login-email-error" : undefined}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted"
              placeholder="name@institution.edu"
            />
            {fieldErrors.email ? (
              <p id="login-email-error" className="mt-1 text-xs text-danger">
                {fieldErrors.email}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="login-password" className="block text-sm font-medium mb-1.5">
              Password
            </label>
            <div className="relative">
              <input
                id="login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? "login-password-error" : undefined}
                className="w-full rounded-md border border-border bg-surface px-3 py-2 pr-10 text-sm text-text"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-text-muted hover:text-text"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
            {fieldErrors.password ? (
              <p id="login-password-error" className="mt-1 text-xs text-danger">
                {fieldErrors.password}
              </p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={isLoggingIn}
            className="w-full rounded-md bg-primary px-4 py-2.5 text-sm font-medium text-primary-fg hover:bg-primary-hover disabled:opacity-60"
          >
            {isLoggingIn ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <p className="mt-6 text-xs text-text-muted border-t border-border pt-4">
          Accounts are created and reset by your institution administrator.
        </p>
      </div>
    </div>
  );
}
