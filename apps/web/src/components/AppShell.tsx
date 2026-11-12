import type { UserRole } from "@slate/contracts";
import {
  Activity,
  BookOpen,
  Cpu,
  FileAudio,
  LayoutDashboard,
  LogOut,
  Menu,
  ScrollText,
  SlidersHorizontal,
  Trash2,
  Upload,
  User as UserIcon,
  Users,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { NavLink } from "react-router";
import { useAuth } from "../lib/use-auth";
import { NotificationBell } from "./NotificationBell";
import { StatusBadge } from "./StatusBadge";

interface NavItem {
  to: string;
  label: string;
  roles: readonly UserRole[];
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: readonly NavItem[] = [
  {
    to: "/dashboard",
    label: "Dashboard",
    roles: ["ADMIN", "TEACHER", "STUDENT"],
    icon: LayoutDashboard,
  },
  {
    to: "/lectures",
    label: "Lectures",
    roles: ["ADMIN", "TEACHER", "STUDENT"],
    icon: FileAudio,
  },
  {
    to: "/lectures/new",
    label: "Upload Lecture",
    roles: ["TEACHER", "ADMIN"],
    icon: Upload,
  },
  {
    to: "/recycle-bin",
    label: "Recycle Bin",
    roles: ["TEACHER", "ADMIN"],
    icon: Trash2,
  },
  {
    to: "/admin/users",
    label: "Users",
    roles: ["ADMIN"],
    icon: Users,
  },
  {
    to: "/admin/academics",
    label: "Academics",
    roles: ["ADMIN"],
    icon: BookOpen,
  },
  {
    to: "/admin/health",
    label: "System Health",
    roles: ["ADMIN"],
    icon: Activity,
  },
  {
    to: "/admin/jobs",
    label: "Processing Jobs",
    roles: ["ADMIN"],
    icon: Cpu,
  },
  {
    to: "/admin/audit-events",
    label: "Audit Logs",
    roles: ["ADMIN"],
    icon: ScrollText,
  },
  {
    to: "/admin/providers",
    label: "Providers",
    roles: ["ADMIN"],
    icon: SlidersHorizontal,
  },
  {
    to: "/profile",
    label: "Profile",
    roles: ["ADMIN", "TEACHER", "STUDENT"],
    icon: UserIcon,
  },
];

const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "Administrator",
  TEACHER: "Teacher",
  STUDENT: "Student",
};

export function AppShell({ children }: { children: ReactNode }) {
  const { session, logout, isLoggingOut } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  if (!session) {
    return null;
  }

  const allowedItems = NAV_ITEMS.filter((item) => item.roles.includes(session.user.role));

  return (
    <div className="min-h-screen bg-bg text-text flex flex-col md:flex-row">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-fg"
      >
        Skip to main content
      </a>

      <aside
        aria-label="Primary navigation"
        className={`${
          mobileOpen ? "block" : "hidden"
        } md:block md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-border bg-surface`}
      >
        <div className="hidden md:flex items-center justify-between px-5 h-16 border-b border-border">
          <span className="text-lg font-semibold tracking-tight text-text">Slate</span>
          <StatusBadge tone="info">{ROLE_LABELS[session.user.role]}</StatusBadge>
        </div>

        <nav className="p-3 space-y-1">
          {allowedItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-primary text-primary-fg"
                      : "text-text-muted hover:bg-surface-elevated hover:text-text"
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 border-b border-border bg-surface px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 md:hidden">
            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-expanded={mobileOpen}
              aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
              className="rounded-md border border-border p-2 text-text hover:bg-surface-elevated"
            >
              {mobileOpen ? (
                <X className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Menu className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            <span className="text-base font-semibold">Slate</span>
          </div>

          <div className="hidden md:block text-sm text-text-muted">
            Academic Lecture Transcripts &amp; Study Notes
          </div>

          <div className="flex items-center gap-3">
            <NotificationBell />
            <div className="text-right hidden sm:block">
              <div className="text-sm font-medium text-text">{session.user.displayName}</div>
              <div className="text-xs text-text-muted">{session.user.email}</div>
            </div>
            <button
              type="button"
              disabled={isLoggingOut}
              onClick={() => void logout()}
              className="inline-flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-medium text-text hover:bg-surface-elevated disabled:opacity-60"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>{isLoggingOut ? "Signing out..." : "Sign out"}</span>
            </button>
          </div>
        </header>

        <main id="main-content" className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
