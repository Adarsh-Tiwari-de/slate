import type {
  CreateShareLinkResponseDto,
  PublicSharedLectureDto,
  RecycleBinItemDto,
  ShareLinkDto,
} from "@slate/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ShareLinksPanel } from "../components/ShareLinksPanel";
import { AuthContext } from "../lib/use-auth";
import { RecycleBinPage } from "./RecycleBinPage";
import { SharedLecturePage } from "./SharedLecturePage";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Milestone 9 Share Links, Public Shared View & Recycle Bin UI", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("creates, displays one-time URL, and revokes share links in ShareLinksPanel", async () => {
    const lectureId = "00000000-0000-4000-8000-000000000901";
    const shareLinkId = "11111111-1111-4000-8000-000000000001";
    let links: ShareLinkDto[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";

        if (url.endsWith(`/lectures/${lectureId}/share-links`) && method === "GET") {
          return jsonResponse(200, { data: { items: links }, meta: { requestId: "r1" } });
        }
        if (url.endsWith(`/lectures/${lectureId}/share-links`) && method === "POST") {
          const created: ShareLinkDto = {
            id: shareLinkId,
            lectureId,
            label: "Guest Deck",
            tokenPrefix: "abc12345",
            createdByUserId: "00000000-0000-4000-8000-000000000002",
            createdByName: "Prof. Meera",
            createdAt: "2026-11-13T00:00:00.000Z",
            revokedAt: null,
            expiresAt: null,
            lastAccessedAt: null,
            accessCount: 0,
          };
          links = [created];
          const response: CreateShareLinkResponseDto = {
            shareLink: created,
            token: "opaque-token-1234567890",
            shareUrl: "http://localhost:5173/shared/opaque-token-1234567890",
          };
          return jsonResponse(201, { data: response, meta: { requestId: "r2" } });
        }
        if (url.endsWith(`/share-links/${shareLinkId}`) && method === "DELETE") {
          links = [{ ...links[0]!, revokedAt: "2026-11-13T01:00:00.000Z" }];
          return new Response(null, { status: 204 });
        }
        return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Not found" } });
      }),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ShareLinksPanel lectureId={lectureId} isPublished={true} />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Manage Share Links" }));
    await waitFor(() => expect(screen.getByText(/No share links have been created/i)).toBeTruthy());

    fireEvent.change(screen.getByPlaceholderText(/Guest syllabus handout/i), {
      target: { value: "Guest Deck" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Share Link" }));

    await waitFor(() =>
      expect(screen.getByText("http://localhost:5173/shared/opaque-token-1234567890")).toBeTruthy(),
    );

    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    await waitFor(() => expect(screen.getByText("Revoked")).toBeTruthy());
  });

  it("renders public SharedLecturePage read-only view and revoked 404 fallback", async () => {
    const validDto: PublicSharedLectureDto = {
      lecture: {
        id: "00000000-0000-4000-8000-000000000901",
        title: "Thermodynamics First Law",
        description: "Hindi + English lecture",
        languageHint: "HINGLISH",
        lectureDate: "2026-11-12",
        courseCode: "PHY101",
        courseTitle: "Physics",
        semesterCode: "S1",
        semesterName: "Sem 1",
        subjectCode: "PHY-T",
        subjectTitle: "Thermo",
        ownerTeacherName: "Prof. Rao",
        publishedAt: "2026-11-13T00:00:00.000Z",
        durationMs: 120000,
      },
      transcript: {
        lectureId: "00000000-0000-4000-8000-000000000901",
        version: {
          id: "11111111-1111-4000-8000-000000000001",
          lectureId: "00000000-0000-4000-8000-000000000901",
          versionNumber: 1,
          source: "MACHINE",
          status: "CURRENT",
          languageDetected: ["hi", "en"],
          languageMode: "HINGLISH",
          providerId: "mock",
          modelId: "v1",
          processingRunId: null,
          createdByUserId: null,
          createdAt: "2026-11-13T00:00:00.000Z",
        },
        speakers: [
          {
            id: "22222222-2222-4000-8000-000000000001",
            providerLabel: "SPEAKER_00",
            displayLabel: "Prof. Rao",
            speakerKind: "TEACHER",
            isPrimaryTeacher: true,
            referenceMatchMethod: null,
          },
        ],
        segments: [
          {
            id: "33333333-3333-4000-8000-000000000001",
            sequenceNumber: 0,
            startMs: 12000,
            endMs: 16000,
            text: "Energy na create hoti hai na destroy.",
            languageCode: "hi-en",
            speakerId: "22222222-2222-4000-8000-000000000001",
            confidence: 0.95,
            isEdited: false,
            overlapGroup: null,
          },
        ],
      },
      notes: {
        lectureId: "00000000-0000-4000-8000-000000000901",
        version: {
          id: "44444444-4444-4000-8000-000000000001",
          lectureId: "00000000-0000-4000-8000-000000000901",
          transcriptVersionId: "11111111-1111-4000-8000-000000000001",
          transcriptVersionNumber: 1,
          versionNumber: 1,
          source: "MACHINE",
          status: "CURRENT",
          languageMode: "HINGLISH",
          schemaVersion: 1,
          providerId: "mock",
          modelId: "v1",
          processingRunId: null,
          createdByUserId: null,
          createdAt: "2026-11-13T00:00:00.000Z",
        },
        content: {
          schemaVersion: 1,
          title: "First Law Notes",
          overview: "Conservation of internal energy.",
          learningObjectives: ["Apply delta U = Q - W"],
          sections: [
            {
              heading: "Core Law",
              summary: "Heat and work change internal energy.",
              keyPoints: ["Adiabatic Q = 0"],
              definitions: [],
              examples: [],
              sourceSegmentIds: [],
            },
          ],
          importantTerms: [],
          recap: [],
          questionsForRevision: [],
        },
        renderedMarkdown: "# First Law Notes",
      },
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.endsWith("/shared/valid-token")) {
          return jsonResponse(200, { data: validDto, meta: { requestId: "s1" } });
        }
        return jsonResponse(404, {
          error: { code: "NOT_FOUND", message: "Shared lecture link is invalid or revoked." },
        });
      }),
    );

    const qc1 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc1}>
        <MemoryRouter initialEntries={["/shared/valid-token"]}>
          <Routes>
            <Route path="/shared/:token" element={<SharedLecturePage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByText("First Law Notes")).toBeTruthy());
    fireEvent.click(screen.getByRole("tab", { name: "Transcript" }));
    expect(screen.getByText("Energy na create hoti hai na destroy.")).toBeTruthy();

    const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc2}>
        <MemoryRouter initialEntries={["/shared/revoked-token"]}>
          <Routes>
            <Route path="/shared/:token" element={<SharedLecturePage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByText("Shared Lecture Unavailable")).toBeTruthy());
  });

  it("renders RecycleBinPage items and restores trashed lecture", async () => {
    const lectureId = "00000000-0000-4000-8000-000000000909";
    let trashed: RecycleBinItemDto[] = [
      {
        id: lectureId,
        title: "Trashed Quantum Mechanics",
        description: "",
        languageHint: "EN",
        lectureDate: "2026-11-12",
        courseId: "00000000-0000-4000-8000-000000000101",
        courseCode: "PHY201",
        courseTitle: "Quantum",
        semesterId: "00000000-0000-4000-8000-000000000201",
        semesterCode: "S2",
        semesterName: "Sem 2",
        subjectId: "00000000-0000-4000-8000-000000000301",
        subjectCode: "QM-1",
        subjectTitle: "Wavefunctions",
        ownerTeacherId: "00000000-0000-4000-8000-000000000002",
        ownerTeacherName: "Prof. Meera",
        processingStatus: "COMPLETED",
        publicationStatus: "TRASHED",
        publishedAt: null,
        durationMs: 60000,
        createdAt: "2026-11-01T00:00:00.000Z",
        updatedAt: "2026-11-13T00:00:00.000Z",
        deletedAt: "2026-11-13T00:00:00.000Z",
        purgeAfter: new Date(Date.now() + 25 * 24 * 60 * 60 * 1000).toISOString(),
        preTrashPublicationStatus: "PUBLISHED",
        canRestore: true,
      },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";
        if (url.endsWith("/lectures/trash") && method === "GET") {
          return jsonResponse(200, { data: { items: trashed }, meta: { requestId: "t1" } });
        }
        if (url.endsWith(`/lectures/${lectureId}/restore`) && method === "POST") {
          const item = { ...trashed[0]!, publicationStatus: "PUBLISHED" };
          trashed = [];
          return jsonResponse(200, { data: item, meta: { requestId: "t2" } });
        }
        return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Not found" } });
      }),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <AuthContext.Provider
          value={{
            session: {
              user: {
                id: "00000000-0000-4000-8000-000000000002",
                email: "meera@slate.local",
                displayName: "Prof. Meera",
                role: "TEACHER",
                status: "ACTIVE",
                mustChangePassword: false,
                lastLoginAt: null,
              },
              csrfToken: "csrf-1",
              permissions: {
                canAccessAdmin: false,
                canUploadLectures: true,
                canManageUsers: false,
                canManageAcademics: false,
                canConfigureProviders: false,
                canViewAuditLogs: false,
                canAccessRecycleBin: true,
              },
            },
            isLoading: false,
            error: null,
            login: vi.fn(),
            logout: vi.fn(),
            changePassword: vi.fn(),
            isLoggingIn: false,
            isLoggingOut: false,
            isChangingPassword: false,
          }}
        >
          <MemoryRouter>
            <RecycleBinPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByText("Trashed Quantum Mechanics")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    await waitFor(() =>
      expect(screen.getByText(/Restored "Trashed Quantum Mechanics" \(PUBLISHED\)/i)).toBeTruthy(),
    );
  });
});
