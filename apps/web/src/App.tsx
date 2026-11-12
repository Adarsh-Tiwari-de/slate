import { BrowserRouter, Navigate, Route, Routes, useMatch } from "react-router";
import { AppShell } from "./components/AppShell";
import { RoleGate } from "./components/RoleGate";
import { AuthProvider } from "./lib/auth-context";
import { useAuth } from "./lib/use-auth";
import { AdminAcademicsPage } from "./pages/AdminAcademicsPage";
import { AdminAuditEventsPage } from "./pages/AdminAuditEventsPage";
import { AdminHealthPage } from "./pages/AdminHealthPage";
import { AdminJobsPage } from "./pages/AdminJobsPage";
import { AdminProvidersPage } from "./pages/AdminProvidersPage";
import { AdminUsersPage } from "./pages/AdminUsersPage";
import { DashboardPage } from "./pages/DashboardPage";
import { ForcePasswordChangePage } from "./pages/ForcePasswordChangePage";
import { LectureDetailPage } from "./pages/LectureDetailPage";
import { LecturesPage } from "./pages/LecturesPage";
import { LoginPage } from "./pages/LoginPage";
import { ProfilePage } from "./pages/ProfilePage";
import { RecycleBinPage } from "./pages/RecycleBinPage";
import { SharedLecturePage } from "./pages/SharedLecturePage";
import { UploadLecturePage } from "./pages/UploadLecturePage";

function ForbiddenPanel() {
  return (
    <div
      role="alert"
      className="rounded-xl border border-danger/30 bg-danger-bg p-6 text-sm text-danger"
    >
      You do not have permission to view this administrative page.
    </div>
  );
}

export function AppRoutes() {
  const sharedMatch = useMatch("/shared/:token");
  const { session, isLoading } = useAuth();

  if (sharedMatch) {
    return (
      <Routes>
        <Route path="/shared/:token" element={<SharedLecturePage />} />
      </Routes>
    );
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-bg text-text flex items-center justify-center p-4">
        <p className="text-sm text-text-muted">Checking Slate session...</p>
      </div>
    );
  }

  if (!session) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  if (session.user.mustChangePassword) {
    return (
      <Routes>
        <Route path="/change-password" element={<ForcePasswordChangePage />} />
        <Route path="*" element={<Navigate to="/change-password" replace />} />
      </Routes>
    );
  }

  return (
    <AppShell>
      <Routes>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/lectures" element={<LecturesPage />} />
        <Route
          path="/lectures/new"
          element={
            <RoleGate allow={["TEACHER", "ADMIN"]} fallback={<ForbiddenPanel />}>
              <UploadLecturePage />
            </RoleGate>
          }
        />
        <Route path="/lectures/:lectureId" element={<LectureDetailPage />} />
        <Route
          path="/recycle-bin"
          element={
            <RoleGate allow={["TEACHER", "ADMIN"]} fallback={<ForbiddenPanel />}>
              <RecycleBinPage />
            </RoleGate>
          }
        />
        <Route path="/profile" element={<ProfilePage />} />
        <Route
          path="/admin/users"
          element={
            <RoleGate allow={["ADMIN"]} fallback={<ForbiddenPanel />}>
              <AdminUsersPage />
            </RoleGate>
          }
        />
        <Route
          path="/admin/academics"
          element={
            <RoleGate allow={["ADMIN"]} fallback={<ForbiddenPanel />}>
              <AdminAcademicsPage />
            </RoleGate>
          }
        />
        <Route
          path="/admin/health"
          element={
            <RoleGate allow={["ADMIN"]} fallback={<ForbiddenPanel />}>
              <AdminHealthPage />
            </RoleGate>
          }
        />
        <Route
          path="/admin/jobs"
          element={
            <RoleGate allow={["ADMIN"]} fallback={<ForbiddenPanel />}>
              <AdminJobsPage />
            </RoleGate>
          }
        />
        <Route
          path="/admin/audit-events"
          element={
            <RoleGate allow={["ADMIN"]} fallback={<ForbiddenPanel />}>
              <AdminAuditEventsPage />
            </RoleGate>
          }
        />
        <Route
          path="/admin/providers"
          element={
            <RoleGate allow={["ADMIN"]} fallback={<ForbiddenPanel />}>
              <AdminProvidersPage />
            </RoleGate>
          }
        />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </AppShell>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
