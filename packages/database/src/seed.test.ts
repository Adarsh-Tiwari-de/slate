import { describe, expect, it, vi } from "vitest";
import { seedInitialAdmin } from "./seed.js";

describe("seedInitialAdmin", () => {
  it("creates initial admin with argon2id hash and mustChangePassword=true when absent", async () => {
    let createdData: Record<string, unknown> | null = null;
    let auditCreated = false;

    const fakePrisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
      auditEvent: {
        create: vi.fn(),
      },
      $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          user: {
            create: vi.fn(async (args: { data: Record<string, unknown> }) => {
              createdData = args.data;
              return { id: "00000000-0000-4000-8000-000000000001" };
            }),
          },
          auditEvent: {
            create: vi.fn(async () => {
              auditCreated = true;
              return { id: "00000000-0000-4000-8000-000000000002" };
            }),
          },
        };
        return cb(tx);
      }),
    };

    const result = await seedInitialAdmin(
      fakePrisma as unknown as Parameters<typeof seedInitialAdmin>[0],
      {
        email: "admin@slate.local",
        displayName: "Institution Admin",
        password: "SeedAdminPassword-2026!",
      },
    );

    expect(result).toEqual({
      created: true,
      userId: "00000000-0000-4000-8000-000000000001",
    });
    expect(createdData).not.toBeNull();
    expect(createdData!["role"]).toBe("ADMIN");
    expect(createdData!["mustChangePassword"]).toBe(true);
    expect(String(createdData!["passwordHash"]).startsWith("$argon2id$")).toBe(true);
    expect(auditCreated).toBe(true);
  });

  it("does not overwrite existing admin account on repeat runs", async () => {
    const fakePrisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({ id: "existing-admin-id" }),
      },
      auditEvent: { create: vi.fn() },
      $transaction: vi.fn(),
    };

    const result = await seedInitialAdmin(
      fakePrisma as unknown as Parameters<typeof seedInitialAdmin>[0],
      {
        email: "admin@slate.local",
        displayName: "Institution Admin",
        password: "SeedAdminPassword-2026!",
      },
    );

    expect(result).toEqual({ created: false, userId: "existing-admin-id" });
    expect(fakePrisma.$transaction).not.toHaveBeenCalled();
  });
});
