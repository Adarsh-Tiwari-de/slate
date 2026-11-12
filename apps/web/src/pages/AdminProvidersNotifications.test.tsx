import type { NotificationDto, ProviderConfigDto, ProviderTestResultDto } from "@slate/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "../components/AppShell";
import { AuthContext } from "../lib/use-auth";
import { AdminProvidersPage } from "./AdminProvidersPage";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Milestone 10 Admin Providers & Notifications UI", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders AdminProvidersPage, creates provider with env secretReference, and runs connectivity check without raw secrets", async () => {
    const providerIdUuid = "00000000-0000-4000-8000-000000000101";
    let providers: ProviderConfigDto[] = [
      {
        id: providerIdUuid,
        providerType: "AUDIO_PREPROCESSING",
        providerId: "local-ffmpeg",
        displayName: "Local FFmpeg",
        isEnabled: true,
        isDefault: true,
        configurationJson: { sampleRateHz: 16000 },
        secretReference: null,
        secretConfigured: false,
        lastTestedAt: null,
        lastTestStatus: null,
        lastTestMessage: null,
        createdAt: "2026-11-13T00:00:00.000Z",
        updatedAt: "2026-11-13T00:00:00.000Z",
      },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";

        if (url.endsWith("/api/v1/admin/providers") && method === "GET") {
          return jsonResponse(200, { data: { items: providers }, meta: { requestId: "r1" } });
        }

        if (url.endsWith("/api/v1/admin/providers") && method === "POST") {
          const parsed = JSON.parse(String(init?.body ?? "{}")) as {
            providerType: ProviderConfigDto["providerType"];
            providerId: string;
            displayName: string;
            secretReference?: string | null;
            configurationJson: Record<string, unknown>;
            isEnabled: boolean;
            isDefault: boolean;
          };
          const created: ProviderConfigDto = {
            id: "00000000-0000-4000-8000-000000000102",
            providerType: parsed.providerType,
            providerId: parsed.providerId,
            displayName: parsed.displayName,
            isEnabled: parsed.isEnabled,
            isDefault: parsed.isDefault,
            configurationJson: parsed.configurationJson,
            secretReference: parsed.secretReference ?? null,
            secretConfigured: parsed.secretReference === "OPENAI_API_KEY",
            lastTestedAt: null,
            lastTestStatus: null,
            lastTestMessage: null,
            createdAt: "2026-11-13T00:01:00.000Z",
            updatedAt: "2026-11-13T00:01:00.000Z",
          };
          providers = [...providers, created];
          return jsonResponse(201, { data: created, meta: { requestId: "r2" } });
        }

        if (url.endsWith(`/api/v1/admin/providers/${providerIdUuid}/test`) && method === "POST") {
          const result: ProviderTestResultDto = {
            id: providerIdUuid,
            providerId: "local-ffmpeg",
            providerType: "AUDIO_PREPROCESSING",
            status: "PASS",
            testedAt: "2026-11-13T00:02:00.000Z",
            message: "FFmpeg/FFprobe binaries verified.",
          };
          providers = providers.map((p) =>
            p.id === providerIdUuid
              ? {
                  ...p,
                  lastTestedAt: result.testedAt,
                  lastTestStatus: "PASS",
                  lastTestMessage: result.message,
                }
              : p,
          );
          return jsonResponse(200, { data: result, meta: { requestId: "r3" } });
        }

        return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Not found" } });
      }),
    );

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <AdminProvidersPage />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("Local FFmpeg")).toBeInTheDocument();
    expect(screen.getByText(/Raw secrets are never saved or displayed/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Provider Type"), { target: { value: "STT" } });
    fireEvent.change(screen.getByLabelText("Provider ID"), { target: { value: "openai-stt" } });
    fireEvent.change(screen.getByLabelText("Display Name"), {
      target: { value: "OpenAI Whisper" },
    });
    fireEvent.change(screen.getByLabelText(/Secret Environment Variable Reference/i), {
      target: { value: "OPENAI_API_KEY" },
    });
    fireEvent.change(screen.getByLabelText(/Non-Secret Configuration JSON/i), {
      target: { value: '{"model":"whisper-1"}' },
    });
    fireEvent.click(screen.getByRole("button", { name: /add provider/i }));

    expect(await screen.findByText("OpenAI Whisper")).toBeInTheDocument();
    expect(screen.getByText("OPENAI_API_KEY")).toBeInTheDocument();
    expect(screen.getByText("Env configured")).toBeInTheDocument();

    const testButtons = screen.getAllByRole("button", { name: /test connectivity/i });
    fireEvent.click(testButtons[0]!);

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("FFmpeg/FFprobe binaries verified.");
    });
  });

  it("displays NotificationBell unread badge in AppShell and marks notifications read", async () => {
    const lectureId = "00000000-0000-4000-8000-000000000777";
    const notifId = "00000000-0000-4000-8000-000000000888";
    let items: NotificationDto[] = [
      {
        id: notifId,
        type: "PROCESSING_READY",
        title: "Lecture ready for review",
        body: '"Week 1 Acoustics" finished processing and is awaiting your review.',
        resourceType: "LECTURE",
        resourceId: lectureId,
        readAt: null,
        createdAt: "2026-11-13T00:05:00.000Z",
      },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";

        if (url.endsWith("/api/v1/notifications") && method === "GET") {
          return jsonResponse(200, {
            data: {
              items,
              unreadCount: items.filter((i) => i.readAt === null).length,
            },
            meta: { requestId: "n1" },
          });
        }

        if (url.endsWith(`/api/v1/notifications/${notifId}/read`) && method === "POST") {
          items = items.map((i) =>
            i.id === notifId ? { ...i, readAt: "2026-11-13T00:06:00.000Z" } : i,
          );
          return jsonResponse(200, { data: items[0], meta: { requestId: "n2" } });
        }

        return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Not found" } });
      }),
    );

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/dashboard"]}>
          <AuthContext.Provider
            value={{
              session: {
                user: {
                  id: "00000000-0000-4000-8000-000000000010",
                  email: "teacher@slate.local",
                  displayName: "Dr. Rao",
                  role: "TEACHER",
                  status: "ACTIVE",
                  mustChangePassword: false,
                  lastLoginAt: null,
                },
                permissions: {
                  canAccessAdmin: false,
                  canUploadLectures: true,
                  canManageUsers: false,
                  canManageAcademics: false,
                  canConfigureProviders: false,
                  canViewAuditLogs: false,
                  canAccessRecycleBin: true,
                },
                csrfToken: "csrf",
              },
              isLoading: false,
              error: null,
              isLoggingIn: false,
              isLoggingOut: false,
              isChangingPassword: false,
              login: async () => {
                throw new Error("unused");
              },
              logout: async () => {},
              changePassword: async () => {
                throw new Error("unused");
              },
            }}
          >
            <Routes>
              <Route
                path="/dashboard"
                element={
                  <AppShell>
                    <div>Dashboard body</div>
                  </AppShell>
                }
              />
            </Routes>
          </AuthContext.Provider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const badge = await screen.findByTestId("notification-unread-badge");
    expect(badge).toHaveTextContent("1");

    fireEvent.click(screen.getByRole("button", { name: /notifications/i }));
    expect(await screen.findByText("Lecture ready for review")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open lecture/i })).toHaveAttribute(
      "href",
      `/lectures/${lectureId}`,
    );

    fireEvent.click(screen.getByRole("button", { name: /mark lecture ready for review as read/i }));

    await waitFor(() => {
      expect(screen.queryByTestId("notification-unread-badge")).not.toBeInTheDocument();
    });
  });
});
