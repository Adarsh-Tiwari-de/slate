import type {
  CreateProviderConfigRequest,
  NotificationDto,
  ProviderType,
  UpdateProviderConfigRequest,
} from "@slate/contracts";
import { Prisma, type Notification, type PrismaClient, type ProviderConfig } from "@slate/database";
import { AppError } from "../lib/errors.js";
import type {
  ProvidersNotificationsStore,
  StoredProviderConfigRecord,
} from "../services/providers-notifications-service.js";

function toProviderRecord(row: ProviderConfig): StoredProviderConfigRecord {
  const configObj =
    row.configurationJson !== null &&
    typeof row.configurationJson === "object" &&
    !Array.isArray(row.configurationJson)
      ? (row.configurationJson as Record<string, unknown>)
      : {};

  return {
    id: row.id,
    providerType: row.providerType as ProviderType,
    providerId: row.providerId,
    displayName: row.displayName,
    isEnabled: row.isEnabled,
    isDefault: row.isDefault,
    configurationJson: configObj,
    secretReference: row.secretReference,
    lastTestedAt: row.lastTestedAt,
    lastTestStatus:
      row.lastTestStatus === "PASS" || row.lastTestStatus === "FAIL" ? row.lastTestStatus : null,
    lastTestMessage: row.lastTestMessage,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toNotificationDto(row: Notification): NotificationDto {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    resourceType: row.resourceType,
    resourceId: row.resourceId,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export class PrismaProvidersNotificationsStore implements ProvidersNotificationsStore {
  constructor(private readonly prisma: PrismaClient) {}

  async listProviders(): Promise<StoredProviderConfigRecord[]> {
    const rows = await this.prisma.providerConfig.findMany({
      orderBy: [{ providerType: "asc" }, { isDefault: "desc" }, { displayName: "asc" }],
    });
    return rows.map(toProviderRecord);
  }

  async findProviderById(id: string): Promise<StoredProviderConfigRecord | null> {
    const row = await this.prisma.providerConfig.findUnique({ where: { id } });
    return row ? toProviderRecord(row) : null;
  }

  async createProvider(input: CreateProviderConfigRequest): Promise<StoredProviderConfigRecord> {
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        if (input.isDefault) {
          await tx.providerConfig.updateMany({
            where: { providerType: input.providerType, isDefault: true },
            data: { isDefault: false },
          });
        }
        return tx.providerConfig.create({
          data: {
            providerType: input.providerType,
            providerId: input.providerId,
            displayName: input.displayName,
            isEnabled: input.isEnabled,
            isDefault: input.isDefault,
            configurationJson: input.configurationJson as Prisma.InputJsonValue,
            secretReference: input.secretReference ?? null,
          },
        });
      });
      return toProviderRecord(row);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new AppError({
          statusCode: 409,
          code: "CONFLICT",
          message: `Provider "${input.providerId}" for ${input.providerType} already exists.`,
          cause: error,
        });
      }
      throw error;
    }
  }

  async updateProvider(
    id: string,
    input: UpdateProviderConfigRequest,
  ): Promise<StoredProviderConfigRecord | null> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.providerConfig.findUnique({ where: { id } });
      if (!existing) {
        return null;
      }

      if (input.isDefault === true) {
        await tx.providerConfig.updateMany({
          where: {
            providerType: existing.providerType,
            isDefault: true,
            id: { not: id },
          },
          data: { isDefault: false },
        });
      }

      const updated = await tx.providerConfig.update({
        where: { id },
        data: {
          ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
          ...(input.isEnabled !== undefined ? { isEnabled: input.isEnabled } : {}),
          ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
          ...(input.configurationJson !== undefined
            ? { configurationJson: input.configurationJson as Prisma.InputJsonValue }
            : {}),
          ...(input.secretReference !== undefined
            ? { secretReference: input.secretReference }
            : {}),
        },
      });
      return toProviderRecord(updated);
    });
  }

  async recordProviderTestResult(input: {
    id: string;
    testedAt: Date;
    status: "PASS" | "FAIL";
    message: string;
  }): Promise<StoredProviderConfigRecord | null> {
    const row = await this.prisma.providerConfig.update({
      where: { id: input.id },
      data: {
        lastTestedAt: input.testedAt,
        lastTestStatus: input.status,
        lastTestMessage: input.message,
      },
    });
    return toProviderRecord(row);
  }

  async listNotificationsForUser(
    userId: string,
    options?: { unreadOnly?: boolean; limit?: number },
  ): Promise<{ items: NotificationDto[]; unreadCount: number }> {
    const [rows, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: {
          userId,
          ...(options?.unreadOnly ? { readAt: null } : {}),
        },
        orderBy: [{ createdAt: "desc" }],
        take: options?.limit ?? 50,
      }),
      this.prisma.notification.count({
        where: { userId, readAt: null },
      }),
    ]);

    return {
      items: rows.map(toNotificationDto),
      unreadCount,
    };
  }

  async markNotificationRead(
    userId: string,
    notificationId: string,
    readAt: Date,
  ): Promise<NotificationDto | null> {
    const existing = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId },
    });
    if (!existing) {
      return null;
    }

    const updated =
      existing.readAt !== null
        ? existing
        : await this.prisma.notification.update({
            where: { id: notificationId },
            data: { readAt },
          });
    return toNotificationDto(updated);
  }

  async markAllNotificationsRead(userId: string, readAt: Date): Promise<number> {
    const res = await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt },
    });
    return res.count;
  }
}
