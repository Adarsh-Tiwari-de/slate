import { describe, expect, it } from "vitest";
import {
  generateOpaqueToken,
  hashPassword,
  hashSessionToken,
  timingSafeHexEquals,
  verifyPassword,
  verifyPasswordOrDummy,
} from "./crypto.js";

describe("crypto utilities", () => {
  it("hashes and verifies passwords with Argon2id", async () => {
    const hash = await hashPassword("CorrectHorseBattery-2026!");
    expect(hash.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(hash, "CorrectHorseBattery-2026!")).toBe(true);
    expect(await verifyPassword(hash, "wrong-password")).toBe(false);
    expect(await verifyPasswordOrDummy(null, "anything")).toBe(false);
  });

  it("generates unique opaque tokens and verifies HMAC hashes in constant time", () => {
    const t1 = generateOpaqueToken(32);
    const t2 = generateOpaqueToken(32);
    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(40);

    const h1 = hashSessionToken(t1, "secret-key-min-32-chars-1234567890");
    const h2 = hashSessionToken(t1, "secret-key-min-32-chars-1234567890");
    const h3 = hashSessionToken(t2, "secret-key-min-32-chars-1234567890");
    expect(timingSafeHexEquals(h1, h2)).toBe(true);
    expect(timingSafeHexEquals(h1, h3)).toBe(false);
  });
});
