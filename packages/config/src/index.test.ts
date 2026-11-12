import { describe, expect, it } from "vitest";
import { parseAppConfig, parseSeedAdminConfig, parseTrustProxySetting } from "./index.js";

const validBaseEnv: Record<string, string | undefined> = {
  NODE_ENV: "development",
  DATABASE_URL: "postgresql://slate:pass@127.0.0.1:5432/slate",
  REDIS_URL: "redis://127.0.0.1:6379",
  SESSION_SECRET: "a-very-long-development-session-secret-1234",
};

describe("@slate/config", () => {
  it("parses valid development environment with safe defaults", () => {
    const cfg = parseAppConfig(validBaseEnv);
    expect(cfg.apiPort).toBe(4000);
    expect(cfg.cookieSecure).toBe(false);
    expect(cfg.maxAudioDurationSeconds).toBe(7200);
    expect(cfg.trashRetentionDays).toBe(30);
    expect(cfg.studentAudioPlaybackEnabled).toBe(false);
  });

  it("rejects production environment using dev placeholder session secret", () => {
    expect(() =>
      parseAppConfig({
        ...validBaseEnv,
        NODE_ENV: "production",
        SESSION_SECRET: "dev-only-replace-this-session-secret-min-32-chars",
        COOKIE_SECURE: "true",
      }),
    ).toThrow(/SESSION_SECRET/);
  });

  it("rejects insecure cookies in production", () => {
    expect(() =>
      parseAppConfig({
        ...validBaseEnv,
        NODE_ENV: "production",
        SESSION_SECRET: "prod-unique-secret-key-at-least-32-characters",
        COOKIE_SECURE: "false",
      }),
    ).toThrow(/COOKIE_SECURE/);
  });

  it("does not leak secret value when validation fails", () => {
    const shortSecret = "too-short-secret-value";
    let errorMessage = "";
    try {
      parseAppConfig({
        ...validBaseEnv,
        SESSION_SECRET: shortSecret,
      });
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : String(err);
    }
    expect(errorMessage).toContain("SESSION_SECRET");
    expect(errorMessage).not.toContain(shortSecret);
  });

  it("parses trust proxy values safely", () => {
    expect(parseTrustProxySetting(undefined)).toBe(false);
    expect(parseTrustProxySetting("false")).toBe(false);
    expect(parseTrustProxySetting("true")).toBe(true);
    expect(parseTrustProxySetting("1")).toBe(1);
    expect(() => parseTrustProxySetting("99")).toThrow();
  });

  it("validates seed admin environment variables without hard-coded secrets", () => {
    const seed = parseSeedAdminConfig({
      SEED_ADMIN_EMAIL: "Admin@Slate.Local",
      SEED_ADMIN_NAME: "Institution Admin",
      SEED_ADMIN_PASSWORD: "Strong-Admin-Password-2026!",
    });
    expect(seed.email).toBe("admin@slate.local");
    expect(() => parseSeedAdminConfig({})).toThrow();
  });
});
