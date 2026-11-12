import type {
  CreateProviderConfigRequest,
  NotificationDto,
  NotificationsListDto,
  ProviderConfigDto,
  ProviderTestResultDto,
  UpdateProviderConfigRequest,
} from "@slate/contracts";
import { apiRequest } from "./api-client";

export function listAdminProviders(signal?: AbortSignal): Promise<{ items: ProviderConfigDto[] }> {
  return apiRequest<{ items: ProviderConfigDto[] }>("/api/v1/admin/providers", { signal });
}

export function createAdminProvider(
  input: CreateProviderConfigRequest,
): Promise<ProviderConfigDto> {
  return apiRequest<ProviderConfigDto>("/api/v1/admin/providers", {
    method: "POST",
    body: input,
  });
}

export function updateAdminProvider(
  providerConfigId: string,
  input: UpdateProviderConfigRequest,
): Promise<ProviderConfigDto> {
  return apiRequest<ProviderConfigDto>(`/api/v1/admin/providers/${providerConfigId}`, {
    method: "PATCH",
    body: input,
  });
}

export function testAdminProvider(providerConfigId: string): Promise<ProviderTestResultDto> {
  return apiRequest<ProviderTestResultDto>(`/api/v1/admin/providers/${providerConfigId}/test`, {
    method: "POST",
    body: {},
  });
}

export function listNotifications(
  unreadOnly = false,
  signal?: AbortSignal,
): Promise<NotificationsListDto> {
  const params = new URLSearchParams();
  if (unreadOnly) {
    params.set("unreadOnly", "true");
  }
  const suffix = params.size > 0 ? `?${params.toString()}` : "";
  return apiRequest<NotificationsListDto>(`/api/v1/notifications${suffix}`, { signal });
}

export function markNotificationRead(notificationId: string): Promise<NotificationDto> {
  return apiRequest<NotificationDto>(`/api/v1/notifications/${notificationId}/read`, {
    method: "POST",
    body: {},
  });
}

export function markAllNotificationsRead(): Promise<{ updatedCount: number }> {
  return apiRequest<{ updatedCount: number }>("/api/v1/notifications/read-all", {
    method: "POST",
    body: {},
  });
}
