import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseSeedAdminConfig, type SeedAdminConfig } from "@slate/config";
import argon2 from "argon2";
import { config as loadDotenv } from "dotenv";
import { createDatabaseConnection, type PrismaClient } from "./index.js";

export async function seedInitialAdmin(
  prisma: Pick<PrismaClient, "user" | "auditEvent" | "$transaction">,
  adminConfig: SeedAdminConfig,
): Promise<{ created: boolean; userId: string }> {
  const existing = await prisma.user.findUnique({
    where: { email: adminConfig.email },
    select: { id: true },
  });

  if (existing) {
    return { created: false, userId: existing.id };
  }

  const passwordHash = await argon2.hash(adminConfig.password, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email: adminConfig.email,
        displayName: adminConfig.displayName,
        passwordHash,
        role: "ADMIN",
        status: "ACTIVE",
        mustChangePassword: true,
      },
      select: { id: true },
    });

    await tx.auditEvent.create({
      data: {
        actorUserId: null,
        action: "ADMIN_SEED_CREATED",
        resourceType: "USER",
        resourceId: user.id,
        metadata: {
          role: "ADMIN",
          mustChangePassword: true,
        },
      },
    });

    return user;
  });

  return { created: true, userId: created.id };
}

export async function seedDefaultProviders(
  prisma: Pick<PrismaClient, "providerConfig">,
): Promise<number> {
  const defaults = [
    {
      providerType: "AUDIO_PREPROCESSING" as const,
      providerId: "ffmpeg",
      displayName: "Local FFmpeg Audio Preprocessor",
      isEnabled: true,
      isDefault: true,
      configurationJson: { chunkSeconds: 600, overlapSeconds: 5 },
      secretReference: null,
    },
    {
      providerType: "STT" as const,
      providerId: "mock",
      displayName: "Mock STT Provider (Offline Fixture)",
      isEnabled: true,
      isDefault: true,
      configurationJson: { supportsHinglish: true },
      secretReference: null,
    },
    {
      providerType: "DIARIZATION" as const,
      providerId: "mock",
      displayName: "Mock Speaker Diarization",
      isEnabled: true,
      isDefault: true,
      configurationJson: {},
      secretReference: null,
    },
    {
      providerType: "LLM" as const,
      providerId: "mock",
      displayName: "Mock Structured Notes Generator",
      isEnabled: true,
      isDefault: true,
      configurationJson: {},
      secretReference: null,
    },
  ];

  let upserted = 0;
  for (const item of defaults) {
    await prisma.providerConfig.upsert({
      where: {
        providerType_providerId: {
          providerType: item.providerType,
          providerId: item.providerId,
        },
      },
      update: {},
      create: item,
    });
    upserted += 1;
  }
  return upserted;
}

async function runSeed(): Promise<void> {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  loadDotenv({ path: path.resolve(__dirname, "../../../.env") });
  loadDotenv({ path: path.resolve(__dirname, "../.env") });

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required to run database seeding.");
  }

  const adminConfig = parseSeedAdminConfig(process.env);
  const db = createDatabaseConnection(databaseUrl);

  try {
    const result = await seedInitialAdmin(db.prisma, adminConfig);
    console.log(
      result.created
        ? `Seeded initial Admin user (${result.userId}). Password rotation required on first login.`
        : `Initial Admin user already exists (${result.userId}); skipped creation.`,
    );
    const providerCount = await seedDefaultProviders(db.prisma);
    console.log(`Verified ${providerCount} baseline provider configurations.`);
  } finally {
    await db.disconnect();
  }
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  runSeed().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : "Database seed failed.");
    process.exitCode = 1;
  });
}
