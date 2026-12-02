import type { NotificationDto, NotificationsListDto } from "@slate/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Check, CheckCheck } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../lib/admin-providers-notifications-api";
import type { ApiClientError } from "../lib/api-client";

export function NotificationBell() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const notificationsQuery = useQuery<NotificationsListDto, ApiClientError>({
    queryKey: ["notifications"],
    queryFn: ({ signal }) => listNotifications(false, signal),
    retry: false,
    refetchInterval: 5_000,
  });

  const markReadMutation = useMutation<NotificationDto, ApiClientError, string>({
    mutationFn: (notificationId) => markNotificationRead(notificationId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const markAllMutation = useMutation<{ updatedCount: number }, ApiClientError, void>({
    mutationFn: () => markAllNotificationsRead(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;
  const items = notificationsQuery.data?.items ?? [];

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : "Notifications"}
        aria-expanded={open}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) {
            void notificationsQuery.refetch();
          }
        }}
        className="relative inline-flex items-center justify-center rounded-md border border-border bg-surface p-2 text-text hover:bg-surface-elevated"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            data-testid="notification-unread-badge"
            className="absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 rounded-full bg-danger text-[10px] font-semibold text-white flex items-center justify-center"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="region"
          aria-label="Notifications panel"
          className="absolute right-0 mt-2 w-80 sm:w-96 max-w-[calc(100vw-2rem)] rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] shadow-lg z-50 overflow-hidden"
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-bg/40">
            <h2 className="text-sm font-semibold text-text">Notifications</h2>
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={markAllMutation.isPending}
                onClick={() => markAllMutation.mutate()}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline disabled:opacity-60"
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Mark all read</span>
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-border">
            {notificationsQuery.isError ? (
              <div className="p-4 text-xs text-text-muted">
                Unable to load notifications right now.
              </div>
            ) : items.length === 0 ? (
              <div className="p-4 text-sm text-text-muted text-center">No notifications yet.</div>
            ) : (
              items.map((item) => {
                const isUnread = item.readAt === null;
                return (
                  <div
                    key={item.id}
                    className={`p-3.5 space-y-1.5 ${isUnread ? "bg-surface-elevated/60" : "bg-surface"}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-medium text-text">{item.title}</div>
                      {isUnread && (
                        <button
                          type="button"
                          onClick={() => markReadMutation.mutate(item.id)}
                          aria-label={`Mark ${item.title} as read`}
                          className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[11px] font-medium text-text-muted hover:text-text hover:bg-bg shrink-0"
                        >
                          <Check className="h-3 w-3" aria-hidden="true" />
                          <span>Mark read</span>
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-text-muted">{item.body}</p>
                    <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-text-muted">
                      <span>{new Date(item.createdAt).toLocaleString()}</span>
                      {item.resourceType?.toUpperCase() === "LECTURE" && item.resourceId && (
                        <Link
                          to={`/lectures/${item.resourceId}`}
                          onClick={() => {
                            if (isUnread) {
                              markReadMutation.mutate(item.id);
                            }
                            setOpen(false);
                          }}
                          className="font-medium text-primary hover:underline"
                        >
                          Open lecture
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
