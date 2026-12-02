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

export function AppShell({ children }: { children: ReactNode }) {
  const { session, logout, isLoggingOut } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  if (!session) {
    return null;
  }

  const allowedItems = NAV_ITEMS.filter((item) => item.roles.includes(session.user.role));

  return (
    <div className="min-h-screen bg-[#FFFFFF] text-[#111827] flex flex-col md:flex-row">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-[#2563EB] focus:px-3 focus:py-2 focus:text-white"
      >
        Skip to main content
      </a>

      {/* Slim 56px icon-only left navigation rail on desktop */}
      <aside
        aria-label="Primary navigation"
        className={`${
          mobileOpen ? "flex" : "hidden"
        } md:flex flex-col justify-between shrink-0 w-full md:w-[56px] md:sticky md:top-0 md:h-screen border-b md:border-b-0 md:border-r border-[#E5E7EB] bg-[#F9FAFB] z-30`}
      >
        <div className="flex flex-col items-stretch md:items-center py-3 px-2 md:px-0 gap-3">
          {/* Brand mark */}
          <NavLink
            to="/dashboard"
            aria-label="Slate Home"
            onClick={() => setMobileOpen(false)}
            className="hidden md:flex h-9 w-9 items-center justify-center rounded-xl bg-[#111827] text-white font-heading text-sm font-bold tracking-tight shadow-xs"
          >
            S
          </NavLink>

          <nav className="flex flex-col gap-1 w-full md:items-center">
            {allowedItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  aria-label={item.label}
                  title={item.label}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    `group relative flex items-center gap-3 md:justify-center rounded-lg px-3 py-2 md:px-0 md:h-9 md:w-9 text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-[#EFF6FF] text-[#2563EB]"
                        : "text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
                    }`
                  }
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                  <span className="md:hidden">{item.label}</span>
                  <span
                    role="tooltip"
                    className="hidden md:block pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity fixed left-[64px] z-50 rounded-md bg-[#111827] px-2.5 py-1 text-xs font-medium text-white shadow-md whitespace-nowrap"
                  >
                    {item.label}
                  </span>
                </NavLink>
              );
            })}
          </nav>
        </div>

        {/* Bottom rail utility controls */}
        <div className="hidden md:flex flex-col items-center gap-2 pb-4">
          <NavLink
            to="/profile"
            aria-label="Account & Profile"
            title={`${session.user.displayName} (${session.user.role})`}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#EFF6FF] text-[#2563EB] font-heading text-xs font-bold"
          >
            {session.user.displayName.slice(0, 1).toUpperCase()}
          </NavLink>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 bg-[#FFFFFF]">
        {/* Minimal top utility bar (desktop + mobile) */}
        <header className="h-14 border-b border-[#F3F4F6] bg-[#FFFFFF] px-4 sm:px-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 md:hidden">
            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-expanded={mobileOpen}
              aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
              className="rounded-md border border-[#E5E7EB] p-2 text-[#111827] hover:bg-[#F9FAFB]"
            >
              {mobileOpen ? (
                <X className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Menu className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            <span className="font-heading text-base font-bold text-[#111827]">Slate</span>
          </div>

          <div className="hidden md:block" />

          <div className="flex items-center gap-3">
            <NotificationBell />
            <div className="hidden sm:flex items-center gap-2 text-right pl-1">
              <span className="text-xs font-medium text-[#111827]">
                {session.user.displayName}
              </span>
              <span className="rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[11px] font-medium text-[#4B5563]">
                {session.user.role}
              </span>
            </div>
            <button
              type="button"
              disabled={isLoggingOut}
              onClick={() => void logout()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F9FAFB] disabled:opacity-60 transition-colors"
            >
              <LogOut className="h-3.5 w-3.5 text-[#6B7280]" aria-hidden="true" />
              <span>{isLoggingOut ? "Signing out..." : "Sign out"}</span>
            </button>
          </div>
        </header>

        <main id="main-content" className="flex-1 px-6 py-8 sm:px-10 sm:py-10 max-w-[1200px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
