import path from "node:path";
import process from "node:process";
import { parseAppConfig } from "@slate/config";
import { createDatabaseConnection } from "@slate/database";
import { config as loadDotenv } from "dotenv";
import { hashPassword } from "../apps/api/src/lib/crypto.js";

loadDotenv({ path: path.resolve(process.cwd(), ".env") });

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  const config = parseAppConfig(process.env);
  const db = createDatabaseConnection(config.databaseUrl);

  try {
    if (command === "create-e2e-admin") {
      const [email, password] = args;
      if (!email || !password) throw new Error("Missing email or password");
      const passwordHash = await hashPassword(password);
      const user = await db.prisma.user.create({
        data: {
          email,
          displayName: "E2E Ephemeral Admin",
          passwordHash,
          role: "ADMIN",
          status: "ACTIVE",
          mustChangePassword: false,
        },
      });
      process.stdout.write(user.id);
      return;
    }

    if (command === "seed-failed-run") {
      const lectureId = args[0];
      if (!lectureId) throw new Error("Missing lectureId");
      const lec = await db.prisma.lecture.findUniqueOrThrow({
        where: { id: lectureId },
        select: { ownerTeacherId: true },
      });
      const run = await db.prisma.processingRun.create({
        data: {
          lecture: { connect: { id: lectureId } },
          createdByUser: { connect: { id: lec.ownerTeacherId } },
          triggerType: "RETRY",
          status: "FAILED",
          currentStage: "FAILED",
          progressPercent: null,
          errorCode: "UPSTREAM_TIMEOUT",
          safeErrorMessage: "Simulated upstream STT request timed out.",
          finishedAt: new Date(),
        },
      });
      await db.prisma.lecture.update({
        where: { id: lectureId },
        data: { processingStatus: "FAILED" },
      });
      process.stdout.write(run.id);
      return;
    }

    if (command === "get-lecture-status") {
      const lectureId = args[0];
      if (!lectureId) throw new Error("Missing lectureId");
      const lec = await db.prisma.lecture.findUnique({
        where: { id: lectureId },
        select: { processingStatus: true },
      });
      process.stdout.write(lec?.processingStatus ?? "");
      return;
    }

    if (command === "cleanup") {
      const [courseCode, providerId, ...emails] = args;
      const e2eUsers =
        emails.length > 0
          ? await db.prisma.user.findMany({
              where: { email: { in: emails } },
              select: { id: true },
            })
          : [];
      const userIds = e2eUsers.map((u) => u.id);

      if (userIds.length > 0) {
        await db.prisma.notification
          .deleteMany({ where: { userId: { in: userIds } } })
          .catch(() => {});
      }
      if (courseCode) {
        await db.prisma.lecture
          .deleteMany({ where: { course: { code: courseCode } } })
          .catch(() => {});
        await db.prisma.course.deleteMany({ where: { code: courseCode } }).catch(() => {});
      }
      if (providerId) {
        await db.prisma.providerConfig.deleteMany({ where: { providerId } }).catch(() => {});
      }
      if (userIds.length > 0) {
        await db.prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => {});
      }
      return;
    }

    throw new Error(`Unknown command: ${command ?? ""}`);
  } finally {
    await db.disconnect();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(String(err instanceof Error ? err.message : err));
  process.exit(1);
});
