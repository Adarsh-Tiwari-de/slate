import pino, { type Logger } from "pino";

export function createLogger(level: string): Logger {
  return pino({
    level,
    base: {
      service: "slate-api",
    },
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "req.headers['x-csrf-token']",
        "res.headers['set-cookie']",
        "*.password",
        "*.currentPassword",
        "*.newPassword",
        "*.passwordHash",
        "*.sessionSecret",
        "*.csrfToken",
        "*.token",
        "*.secret",
      ],
      censor: "[REDACTED]",
    },
  });
}
