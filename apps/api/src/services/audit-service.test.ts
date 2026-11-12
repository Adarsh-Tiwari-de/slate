import { describe, expect, it } from "vitest";
import { AuditService, sanitizeAuditMetadata } from "./audit-service.js";
import { TestAuditStore } from "../test/in-memory-test-doubles.js";

describe("AuditService", () => {
  it("redacts sensitive metadata keys recursively before appending", async () => {
    const clean = sanitizeAuditMetadata({
      role: "ADMIN",
      password: "secret",
      nested: {
        csrfToken: "abc",
        apiKey: "xyz",
        safeField: "kept",
      },
    });

    expect(clean).toEqual({
      role: "ADMIN",
      password: "[REDACTED]",
      nested: {
        csrfToken: "[REDACTED]",
        apiKey: "[REDACTED]",
        safeField: "kept",
      },
    });

    const store = new TestAuditStore();
    const service = new AuditService(store);
    await service.record({
      actorUserId: null,
      action: "TEST_EVENT",
      resourceType: "USER",
      metadata: { secretValue: "123", ok: true },
    });

    expect(store.events[0]?.metadata).toEqual({
      secretValue: "[REDACTED]",
      ok: true,
    });
  });
});
