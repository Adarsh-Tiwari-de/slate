import { describe, expect, it } from "vitest";
import {
  AdminJobsListQuerySchema,
  AuditEventsQuerySchema,
  buildLectureProgressChannel,
  ChangePasswordRequestSchema,
  LectureProcessingJobPayloadSchema,
  LoginRequestSchema,
  PaginationQuerySchema,
} from "./index.js";

describe("@slate/contracts", () => {
  it("normalizes login email and rejects empty password", () => {
    const parsed = LoginRequestSchema.parse({
      email: "  Teacher@Slate.Edu ",
      password: "secret-value",
    });
    expect(parsed.email).toBe("teacher@slate.edu");

    expect(() =>
      LoginRequestSchema.parse({
        email: "not-an-email",
        password: "",
      }),
    ).toThrow();
  });

  it("enforces password change policy", () => {
    expect(() =>
      ChangePasswordRequestSchema.parse({
        currentPassword: "OldPassword123!",
        newPassword: "short",
      }),
    ).toThrow();

    expect(() =>
      ChangePasswordRequestSchema.parse({
        currentPassword: "SamePassword123!",
        newPassword: "SamePassword123!",
      }),
    ).toThrow();

    const valid = ChangePasswordRequestSchema.parse({
      currentPassword: "OldPassword123!",
      newPassword: "NewStrongPassword-2026!",
    });
    expect(valid.newPassword).toBe("NewStrongPassword-2026!");
  });

  it("caps pagination limit at 100 and validates audit filters", () => {
    expect(PaginationQuerySchema.parse({}).limit).toBe(20);
    expect(() => PaginationQuerySchema.parse({ limit: 101 })).toThrow();
    expect(AuditEventsQuerySchema.parse({ action: "AUTH_LOGIN_SUCCEEDED", limit: 50 }).limit).toBe(
      50,
    );
  });

  it("validates processing job payloads and builds scoped progress channels", () => {
    const channel = buildLectureProgressChannel("slate", "00000000-0000-4000-8000-000000000010");
    expect(channel).toBe("slate:lecture:00000000-0000-4000-8000-000000000010:events");

    const parsed = LectureProcessingJobPayloadSchema.parse({
      outboxEventId: "00000000-0000-4000-8000-000000000001",
      lectureId: "00000000-0000-4000-8000-000000000002",
      runId: "00000000-0000-4000-8000-000000000003",
      triggerType: "INITIAL_UPLOAD",
      requestedByUserId: "00000000-0000-4000-8000-000000000004",
    });
    expect(parsed.triggerType).toBe("INITIAL_UPLOAD");

    expect(AdminJobsListQuerySchema.parse({ status: "FAILED" }).limit).toBe(50);
  });
});
