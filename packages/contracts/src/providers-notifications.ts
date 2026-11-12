import { z } from "zod";

export const ProviderTypeSchema = z.enum(["STT", "DIARIZATION", "LLM", "AUDIO_PREPROCESSING"]);
export type ProviderType = z.infer<typeof ProviderTypeSchema>;

// Strictly permits environment variable / secret key identifiers (e.g. OPENAI_API_KEY), never raw secrets.
export const SECRET_REFERENCE_REGEX = /^[A-Z][A-Z0-9_]{1,127}$/;

const FORBIDDEN_CONFIG_KEY_RE =
  /(^|_)(api_?key|secret|password|passphrase|token|credential|private_?key|auth_?header)/i;

function assertSafeConfigurationJson(
  obj: Record<string, unknown>,
  ctx: z.RefinementCtx,
  pathPrefix: (string | number)[] = ["configurationJson"],
): void {
  for (const [key, value] of Object.entries(obj)) {
    if (FORBIDDEN_CONFIG_KEY_RE.test(key)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [...pathPrefix, key],
        message:
          "Secret values must not be placed in configurationJson; use secretReference instead.",
      });
    } else if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      assertSafeConfigurationJson(value as Record<string, unknown>, ctx, [...pathPrefix, key]);
    }
  }
}

export const ProviderSecretReferenceSchema = z
  .string()
  .trim()
  .regex(
    SECRET_REFERENCE_REGEX,
    "Secret reference must be an uppercase environment variable key (e.g. OPENAI_API_KEY), never a secret value.",
  );

export const CreateProviderConfigRequestSchema = z
  .object({
    providerType: ProviderTypeSchema,
    providerId: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .regex(/^[a-z0-9][a-z0-9_-]*$/, "Provider ID must use lowercase letters, digits, _ or -."),
    displayName: z.string().trim().min(2).max(120),
    isEnabled: z.boolean().default(true),
    isDefault: z.boolean().default(false),
    configurationJson: z.record(z.string(), z.unknown()).default({}),
    secretReference: ProviderSecretReferenceSchema.nullable().optional(),
  })
  .superRefine((data, ctx) => {
    assertSafeConfigurationJson(data.configurationJson, ctx);
  });
export type CreateProviderConfigRequest = z.infer<typeof CreateProviderConfigRequestSchema>;

export const UpdateProviderConfigRequestSchema = z
  .object({
    displayName: z.string().trim().min(2).max(120).optional(),
    isEnabled: z.boolean().optional(),
    isDefault: z.boolean().optional(),
    configurationJson: z.record(z.string(), z.unknown()).optional(),
    secretReference: ProviderSecretReferenceSchema.nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.configurationJson) {
      assertSafeConfigurationJson(data.configurationJson, ctx);
    }
  });
export type UpdateProviderConfigRequest = z.infer<typeof UpdateProviderConfigRequestSchema>;

export const ProviderConfigDtoSchema = z.object({
  id: z.string().uuid(),
  providerType: ProviderTypeSchema,
  providerId: z.string(),
  displayName: z.string(),
  isEnabled: z.boolean(),
  isDefault: z.boolean(),
  configurationJson: z.record(z.string(), z.unknown()),
  secretReference: z.string().nullable(),
  secretConfigured: z.boolean(),
  lastTestedAt: z.string().datetime().nullable(),
  lastTestStatus: z.enum(["PASS", "FAIL"]).nullable(),
  lastTestMessage: z.string().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type ProviderConfigDto = z.infer<typeof ProviderConfigDtoSchema>;

export const ProviderTestResultDtoSchema = z.object({
  id: z.string().uuid(),
  providerId: z.string(),
  providerType: ProviderTypeSchema,
  status: z.enum(["PASS", "FAIL"]),
  testedAt: z.string().datetime(),
  message: z.string(),
});
export type ProviderTestResultDto = z.infer<typeof ProviderTestResultDtoSchema>;

export const NotificationDtoSchema = z.object({
  id: z.string().uuid(),
  type: z.string(),
  title: z.string(),
  body: z.string(),
  resourceType: z.string().nullable(),
  resourceId: z.string().uuid().nullable(),
  readAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type NotificationDto = z.infer<typeof NotificationDtoSchema>;

export const NotificationsListDtoSchema = z.object({
  items: z.array(NotificationDtoSchema),
  unreadCount: z.number().int().nonnegative(),
});
export type NotificationsListDto = z.infer<typeof NotificationsListDtoSchema>;
