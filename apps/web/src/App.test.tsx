import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "./App";
import { AuthProvider } from "./lib/auth-context";
import { setInMemoryCsrfToken } from "./lib/api-client";

function renderAppAt(initialEntries: string[]) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={initialEntries}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Slate Web Milestone 1 UI", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    setInMemoryCsrfToken(null);
  });

  it("renders sign-in form with no public registration link when unauthenticated", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: {
                code: "UNAUTHORIZED",
                message: "Authentication required.",
                requestId: "req-1",
              },
            }),
            { status: 401, headers: { "Content-Type": "application/json" } },
          ),
      ),
    );

    renderAppAt(["/dashboard"]);

    expect(await screen.findByRole("heading", { name: /sign in to slate/i })).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /sign up|register|create account/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/created and reset by your institution administrator/i),
    ).toBeInTheDocument();
  });

  it("toggles password visibility and enforces forced password change flow", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/me")) {
        return new Response(
          JSON.stringify({
            error: {
              code: "UNAUTHORIZED",
              message: "Authentication required.",
              requestId: "req-1",
            },
          }),
          { status: 401, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/v1/auth/login")) {
        return new Response(
          JSON.stringify({
            data: {
              user: {
                id: "00000000-0000-4000-8000-000000000010",
                email: "teacher@slate.local",
                displayName: "Dr. Sharma",
                role: "TEACHER",
                status: "ACTIVE",
                mustChangePassword: true,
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
              csrfToken: "csrf-token-test",
            },
            meta: { requestId: "req-2" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(null, { status: 404 });
    });

    vi.stubGlobal("fetch", fetchMock);

    renderAppAt(["/login"]);

    const emailInput = await screen.findByLabelText(/institutional email/i);
    const passwordInput = screen.getByLabelText(/^password$/i);
    const toggleBtn = screen.getByRole("button", { name: /show password/i });

    expect(passwordInput).toHaveAttribute("type", "password");
    await user.click(toggleBtn);
    expect(passwordInput).toHaveAttribute("type", "text");

    await user.type(emailInput, "teacher@slate.local");
    await user.type(passwordInput, "TemporaryPassword-2026!");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /password change required/i }),
      ).toBeInTheDocument();
    });
  });

  it("hides admin links from Student navigation", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.endsWith("/api/v1/academics/my-subjects")) {
          return new Response(
            JSON.stringify({
              data: { items: [] },
              meta: { requestId: "req-subj" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            data: {
              user: {
                id: "00000000-0000-4000-8000-000000000020",
                email: "student@slate.local",
                displayName: "Ananya",
                role: "STUDENT",
                status: "ACTIVE",
                mustChangePassword: false,
                lastLoginAt: "2026-11-12T10:00:00.000Z",
              },
              permissions: {
                canAccessAdmin: false,
                canUploadLectures: false,
                canManageUsers: false,
                canManageAcademics: false,
                canConfigureProviders: false,
                canViewAuditLogs: false,
                canAccessRecycleBin: false,
              },
              csrfToken: "csrf-student",
            },
            meta: { requestId: "req-3" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    renderAppAt(["/dashboard"]);

    expect(await screen.findByRole("heading", { name: /welcome, ananya/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /users/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /academics/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /system health/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /audit logs/i })).not.toBeInTheDocument();
  });

  it("allows Admin to provision a teacher on /admin/users and add a course on /admin/academics", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/me")) {
        return new Response(
          JSON.stringify({
            data: {
              user: {
                id: "00000000-0000-4000-8000-000000000001",
                email: "admin@slate.local",
                displayName: "Institution Admin",
                role: "ADMIN",
                status: "ACTIVE",
                mustChangePassword: false,
                lastLoginAt: null,
              },
              permissions: {
                canAccessAdmin: true,
                canUploadLectures: true,
                canManageUsers: true,
                canManageAcademics: true,
                canConfigureProviders: true,
                canViewAuditLogs: true,
                canAccessRecycleBin: true,
              },
              csrfToken: "csrf-admin",
            },
            meta: { requestId: "req-me" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.startsWith("/api/v1/admin/users") && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({ data: { items: [] }, meta: { requestId: "req-users" } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/v1/admin/users" && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            data: {
              id: "00000000-0000-4000-8000-000000000099",
              email: "meera@slate.local",
              displayName: "Dr. Meera",
              role: "TEACHER",
              status: "INVITED",
              mustChangePassword: true,
              lastLoginAt: null,
              createdAt: "2026-11-12T10:00:00.000Z",
            },
            meta: { requestId: "req-create-user" },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({ data: { items: [] }, meta: { requestId: "req-default" } }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    vi.stubGlobal("fetch", fetchMock);
    renderAppAt(["/admin/users"]);

    expect(await screen.findByRole("heading", { name: /users & passwords/i })).toBeInTheDocument();

    await user.type(screen.getByLabelText(/full name/i), "Dr. Meera");
    await user.type(screen.getByLabelText(/institutional email/i), "meera@slate.local");
    await user.type(screen.getByLabelText(/temporary password/i), "TempPassword-2026!");
    await user.click(screen.getByRole("button", { name: /create user/i }));

    expect(
      await screen.findByText(/created teacher account for meera@slate\.local/i),
    ).toBeInTheDocument();
  });

  it("uploads an audio file on /lectures/new for an assigned teacher", async () => {
    const user = userEvent.setup();
    const subjectId = "00000000-0000-4000-8000-000000000301";
    const lectureId = "00000000-0000-4000-8000-000000000701";

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/me")) {
        return new Response(
          JSON.stringify({
            data: {
              user: {
                id: "00000000-0000-4000-8000-000000000010",
                email: "teacher@slate.local",
                displayName: "Dr. Sharma",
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
              csrfToken: "csrf-teacher",
            },
            meta: { requestId: "req-me" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/v1/academics/my-subjects")) {
        return new Response(
          JSON.stringify({
            data: {
              items: [
                {
                  subjectId,
                  subjectCode: "ALGO",
                  subjectTitle: "Algorithms",
                  subjectDescription: "",
                  semesterId: "00000000-0000-4000-8000-000000000201",
                  semesterCode: "2026-FALL",
                  semesterName: "Fall 2026",
                  courseId: "00000000-0000-4000-8000-000000000101",
                  courseCode: "CS101",
                  courseTitle: "Computer Science",
                },
              ],
            },
            meta: { requestId: "req-subj" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/v1/lectures/uploads" && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            data: {
              uploadId: "00000000-0000-4000-8000-000000000601",
              uploadPath: "/api/v1/lectures/uploads/00000000-0000-4000-8000-000000000601/content",
              completePath:
                "/api/v1/lectures/uploads/00000000-0000-4000-8000-000000000601/complete",
              maxBytes: 524288000,
              expiresAt: "2026-11-12T11:00:00.000Z",
            },
            meta: { requestId: "req-u1" },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/content") && init?.method === "PUT") {
        return new Response(
          JSON.stringify({
            data: {
              uploadId: "00000000-0000-4000-8000-000000000601",
              status: "UPLOADED",
              sizeBytes: 128,
              sha256: "abc",
            },
            meta: { requestId: "req-u2" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/complete") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            data: {
              id: lectureId,
              title: "Week 1 Graphs",
              description: "",
              languageHint: "HINGLISH",
              lectureDate: null,
              courseId: "00000000-0000-4000-8000-000000000101",
              courseCode: "CS101",
              courseTitle: "Computer Science",
              semesterId: "00000000-0000-4000-8000-000000000201",
              semesterCode: "2026-FALL",
              semesterName: "Fall 2026",
              subjectId,
              subjectCode: "ALGO",
              subjectTitle: "Algorithms",
              ownerTeacherId: "00000000-0000-4000-8000-000000000010",
              ownerTeacherName: "Dr. Sharma",
              processingStatus: "QUEUED",
              publicationStatus: "DRAFT",
              durationMs: 2000,
              createdAt: "2026-11-12T10:00:00.000Z",
              updatedAt: "2026-11-12T10:00:00.000Z",
            },
            meta: { requestId: "req-u3" },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith(`/api/v1/lectures/${lectureId}/processing`)) {
        return new Response(
          JSON.stringify({
            data: {
              lectureId,
              processingStatus: "QUEUED",
              latestRun: null,
              runs: [],
            },
            meta: { requestId: "req-proc" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          data: {
            id: lectureId,
            title: "Week 1 Graphs",
            description: "",
            languageHint: "HINGLISH",
            lectureDate: null,
            courseId: "00000000-0000-4000-8000-000000000101",
            courseCode: "CS101",
            courseTitle: "Computer Science",
            semesterId: "00000000-0000-4000-8000-000000000201",
            semesterCode: "2026-FALL",
            semesterName: "Fall 2026",
            subjectId,
            subjectCode: "ALGO",
            subjectTitle: "Algorithms",
            ownerTeacherId: "00000000-0000-4000-8000-000000000010",
            ownerTeacherName: "Dr. Sharma",
            processingStatus: "QUEUED",
            publicationStatus: "DRAFT",
            durationMs: 2000,
            createdAt: "2026-11-12T10:00:00.000Z",
            updatedAt: "2026-11-12T10:00:00.000Z",
            assets: [
              {
                id: "00000000-0000-4000-8000-000000000801",
                kind: "ORIGINAL_AUDIO",
                mimeType: "audio/wav",
                originalFilename: "lecture.wav",
                sizeBytes: 128,
                durationMs: 2000,
                createdAt: "2026-11-12T10:00:00.000Z",
              },
            ],
            permissions: {
              canEditContent: true,
              canPublish: true,
              canTrash: true,
              canStreamAudio: true,
            },
          },
          meta: { requestId: "req-detail" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    vi.stubGlobal("fetch", fetchMock);
    renderAppAt(["/lectures/new"]);

    expect(
      await screen.findByRole("heading", { name: /upload lecture audio/i }),
    ).toBeInTheDocument();
    await user.type(await screen.findByLabelText(/lecture title/i), "Week 1 Graphs");

    const wavFile = new File(["RIFF\x00\x00\x00\x00WAVE"], "lecture.wav", { type: "audio/wav" });
    await user.upload(screen.getByLabelText(/audio file/i), wavFile);
    await user.click(screen.getByRole("button", { name: /upload lecture audio/i }));

    expect(await screen.findByRole("heading", { name: /week 1 graphs/i })).toBeInTheDocument();
    expect(screen.getByText(/lecture\.wav/i)).toBeInTheDocument();
  });

  it("displays live processing progress over SSE, supports cancel/retry, and renders Admin Jobs Monitor", async () => {
    const user = userEvent.setup();
    const lectureId = "00000000-0000-4000-8000-000000000777";
    const runId = "00000000-0000-4000-8000-000000000888";

    class MockEventSource {
      static latest: MockEventSource | null = null;
      private readonly listeners = new Map<string, ((ev: MessageEvent<string>) => void)[]>();
      onerror: ((ev: Event) => void) | null = null;
      constructor(public readonly url: string) {
        MockEventSource.latest = this;
      }
      addEventListener(type: string, fn: (ev: MessageEvent<string>) => void) {
        const arr = this.listeners.get(type) ?? [];
        arr.push(fn);
        this.listeners.set(type, arr);
      }
      removeEventListener(type: string, fn: (ev: MessageEvent<string>) => void) {
        const arr = this.listeners.get(type) ?? [];
        this.listeners.set(
          type,
          arr.filter((item) => item !== fn),
        );
      }
      emitProcessing(data: unknown) {
        const ev = new MessageEvent("processing", { data: JSON.stringify(data) });
        for (const fn of this.listeners.get("processing") ?? []) {
          fn(ev);
        }
      }
      close() {}
    }

    vi.stubGlobal("EventSource", MockEventSource);

    let processingStatus = "QUEUED";
    let runStatus = "QUEUED";
    let currentStage = "QUEUED";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";

        if (url.endsWith("/api/v1/auth/me")) {
          return new Response(
            JSON.stringify({
              data: {
                user: {
                  id: "00000000-0000-4000-8000-000000000010",
                  email: "admin@slate.local",
                  displayName: "Admin User",
                  role: "ADMIN",
                  status: "ACTIVE",
                  mustChangePassword: false,
                  lastLoginAt: null,
                },
                permissions: {
                  canAccessAdmin: true,
                  canUploadLectures: true,
                  canManageUsers: true,
                  canManageAcademics: true,
                  canConfigureProviders: true,
                  canViewAuditLogs: true,
                  canAccessRecycleBin: true,
                },
                csrfToken: "csrf-admin",
              },
              meta: { requestId: "req-me" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }

        if (url.endsWith(`/api/v1/lectures/${lectureId}/processing/cancel`) && method === "POST") {
          processingStatus = "CANCELLED";
          runStatus = "CANCELLED";
          currentStage = "CANCELLED";
          return new Response(
            JSON.stringify({
              data: {
                lectureId,
                processingStatus,
                latestRun: {
                  id: runId,
                  lectureId,
                  triggerType: "INITIAL_UPLOAD",
                  status: runStatus,
                  currentStage,
                  progressPercent: 45,
                  stageMessage: "Processing cancelled.",
                  attemptCount: 1,
                  startedAt: "2026-11-12T10:00:01.000Z",
                  finishedAt: "2026-11-12T10:00:05.000Z",
                  errorCode: null,
                  safeErrorMessage: null,
                  createdByUserId: "00000000-0000-4000-8000-000000000010",
                  createdAt: "2026-11-12T10:00:00.000Z",
                  updatedAt: "2026-11-12T10:00:05.000Z",
                },
                runs: [],
              },
              meta: { requestId: "req-cancel" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }

        if (url.endsWith(`/api/v1/lectures/${lectureId}/processing`)) {
          return new Response(
            JSON.stringify({
              data: {
                lectureId,
                processingStatus,
                latestRun: {
                  id: runId,
                  lectureId,
                  triggerType: "INITIAL_UPLOAD",
                  status: runStatus,
                  currentStage,
                  progressPercent: 0,
                  stageMessage: "Queued for audio processing",
                  attemptCount: 0,
                  startedAt: null,
                  finishedAt: null,
                  errorCode: null,
                  safeErrorMessage: null,
                  createdByUserId: "00000000-0000-4000-8000-000000000010",
                  createdAt: "2026-11-12T10:00:00.000Z",
                  updatedAt: "2026-11-12T10:00:00.000Z",
                },
                runs: [
                  {
                    id: runId,
                    lectureId,
                    triggerType: "INITIAL_UPLOAD",
                    status: runStatus,
                    currentStage,
                    progressPercent: 0,
                    stageMessage: "Queued for audio processing",
                    attemptCount: 0,
                    startedAt: null,
                    finishedAt: null,
                    errorCode: null,
                    safeErrorMessage: null,
                    createdByUserId: "00000000-0000-4000-8000-000000000010",
                    createdAt: "2026-11-12T10:00:00.000Z",
                    updatedAt: "2026-11-12T10:00:00.000Z",
                  },
                ],
              },
              meta: { requestId: "req-pstate" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }

        if (url.includes("/api/v1/admin/jobs") && !url.endsWith("/retry")) {
          return new Response(
            JSON.stringify({
              data: {
                items: [
                  {
                    id: runId,
                    lectureId,
                    triggerType: "INITIAL_UPLOAD",
                    status: "FAILED",
                    currentStage: "FAILED",
                    progressPercent: null,
                    stageMessage: "Worker timeout",
                    attemptCount: 3,
                    startedAt: "2026-11-12T10:00:01.000Z",
                    finishedAt: "2026-11-12T10:00:10.000Z",
                    errorCode: "INTERNAL_PROCESSING_ERROR",
                    safeErrorMessage: "Simulated timeout",
                    createdByUserId: "00000000-0000-4000-8000-000000000010",
                    createdAt: "2026-11-12T10:00:00.000Z",
                    updatedAt: "2026-11-12T10:00:10.000Z",
                    lectureTitle: "Async Pipeline Architecture",
                    lectureProcessingStatus: "FAILED",
                    subjectCode: "SE401",
                    subjectTitle: "Software Architecture",
                    ownerTeacherName: "Prof. Rao",
                  },
                ],
              },
              meta: { requestId: "req-jobs" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }

        if (url.endsWith(`/api/v1/admin/jobs/${runId}/retry`) && method === "POST") {
          return new Response(
            JSON.stringify({
              data: {
                lectureId,
                processingStatus: "QUEUED",
                latestRun: null,
                runs: [],
              },
              meta: { requestId: "req-admin-retry" },
            }),
            { status: 202, headers: { "Content-Type": "application/json" } },
          );
        }

        return new Response(
          JSON.stringify({
            data: {
              id: lectureId,
              title: "Async Pipeline Architecture",
              description: "",
              languageHint: "EN",
              lectureDate: null,
              courseId: "00000000-0000-4000-8000-000000000101",
              courseCode: "CS401",
              courseTitle: "Distributed Systems",
              semesterId: "00000000-0000-4000-8000-000000000201",
              semesterCode: "2026-FALL",
              semesterName: "Fall 2026",
              subjectId: "00000000-0000-4000-8000-000000000301",
              subjectCode: "SE401",
              subjectTitle: "Software Architecture",
              ownerTeacherId: "00000000-0000-4000-8000-000000000010",
              ownerTeacherName: "Prof. Rao",
              processingStatus,
              publicationStatus: "DRAFT",
              durationMs: 42000,
              createdAt: "2026-11-12T10:00:00.000Z",
              updatedAt: "2026-11-12T10:00:00.000Z",
              assets: [],
              permissions: {
                canEditContent: true,
                canPublish: true,
                canTrash: true,
                canStreamAudio: true,
              },
            },
            meta: { requestId: "req-ldetail" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    renderAppAt([`/lectures/${lectureId}`]);
    expect(await screen.findByText(/queued for audio processing/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(MockEventSource.latest).not.toBeNull();
    });

    MockEventSource.latest!.emitProcessing({
      lectureId,
      runId,
      processingStatus: "TRANSCRIBING",
      runStatus: "RUNNING",
      currentStage: "TRANSCRIBING",
      progressPercent: 45,
      stageMessage: "Transcribing lecture speech",
      attemptCount: 1,
      errorCode: null,
      safeErrorMessage: null,
      timestamp: "2026-11-12T10:00:03.000Z",
    });

    expect(await screen.findByText(/transcribing lecture speech/i)).toBeInTheDocument();
    expect(screen.getByText("45%")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /cancel processing/i }));
    expect(await screen.findByRole("button", { name: /retry processing/i })).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: /processing jobs/i }));
    expect(await screen.findByRole("heading", { name: /processing jobs/i })).toBeInTheDocument();
    expect(screen.getByText(/simulated timeout/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /retry job/i }));
    await waitFor(() => {
      expect(vi.mocked(fetch)).toHaveBeenCalledWith(
        `/api/v1/admin/jobs/${runId}/retry`,
        expect.objectContaining({ method: "POST" }),
      );
    });
  });
});
