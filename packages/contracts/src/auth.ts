import { z } from "zod";
import { UserRoleSchema, UserStatusSchema } from "./common.js";

export const LoginRequestSchema = z.object({
  email: z
    .string()
    .trim()
    .email("Enter a valid email address.")
    .max(320)
    .transform((value) => value.toLowerCase()),
  password: z.string().min(1, "Password is required.").max(256),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export function buildChangePasswordSchema(minLength = 12) {
  return z
    .object({
      currentPassword: z.string().min(1, "Current password is required.").max(256),
      newPassword: z
        .string()
        .min(minLength, `New password must be at least ${minLength} characters.`)
        .max(256, "New password must not exceed 256 characters."),
    })
    .refine((data) => data.newPassword !== data.currentPassword, {
      message: "New password must differ from current password.",
      path: ["newPassword"],
    });
}

export const ChangePasswordRequestSchema = buildChangePasswordSchema(12);
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

export const AuthUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  displayName: z.string().min(1),
  role: UserRoleSchema,
  status: UserStatusSchema,
  mustChangePassword: z.boolean(),
  lastLoginAt: z.string().datetime().nullable(),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const AuthPermissionsSchema = z.object({
  canAccessAdmin: z.boolean(),
  canUploadLectures: z.boolean(),
  canManageUsers: z.boolean(),
  canManageAcademics: z.boolean(),
  canConfigureProviders: z.boolean(),
  canViewAuditLogs: z.boolean(),
  canAccessRecycleBin: z.boolean(),
});
export type AuthPermissions = z.infer<typeof AuthPermissionsSchema>;

export const AuthSessionDataSchema = z.object({
  user: AuthUserSchema,
  permissions: AuthPermissionsSchema,
  csrfToken: z.string().min(1),
});
export type AuthSessionData = z.infer<typeof AuthSessionDataSchema>;
