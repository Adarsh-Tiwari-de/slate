import crypto from "node:crypto";
import argon2 from "argon2";

const ARGON2_OPTIONS: argon2.HashOptions & { raw?: false } = {
  type: argon2.argon2id,
  memoryCost: 65536, // 64 MiB
  timeCost: 3,
  parallelism: 1,
  raw: false,
};

let dummyHashPromise: Promise<string> | null = null;

function getDummyPasswordHash(): Promise<string> {
  if (!dummyHashPromise) {
    const created = argon2.hash("slate-constant-time-dummy-password-never-used", ARGON2_OPTIONS);
    dummyHashPromise = created;
    return created;
  }
  return dummyHashPromise;
}

export async function hashPassword(plainPassword: string): Promise<string> {
  return argon2.hash(plainPassword, ARGON2_OPTIONS);
}

export async function verifyPassword(hash: string, plainPassword: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plainPassword);
  } catch {
    return false;
  }
}

export async function verifyPasswordOrDummy(
  hash: string | null | undefined,
  plainPassword: string,
): Promise<boolean> {
  if (!hash) {
    const dummy = await getDummyPasswordHash();
    await verifyPassword(dummy, plainPassword);
    return false;
  }
  return verifyPassword(hash, plainPassword);
}

export function generateOpaqueToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString("base64url");
}

export function hashSessionToken(token: string, sessionSecret: string): string {
  return crypto.createHmac("sha256", sessionSecret).update(token).digest("hex");
}

export function timingSafeHexEquals(expectedHex: string, candidateHex: string): boolean {
  const expectedBuf = Buffer.from(expectedHex, "utf8");
  const candidateBuf = Buffer.from(candidateHex, "utf8");
  if (expectedBuf.length !== candidateBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, candidateBuf);
}
