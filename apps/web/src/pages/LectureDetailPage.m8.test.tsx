import type { LectureDetailDto, TranscriptDetailDto } from "@slate/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LectureDetailPage } from "./LectureDetailPage";

const LECTURE_ID = "00000000-0000-4000-8000-000000000902";

function makeLecture(overrides?: Partial<LectureDetailDto>): LectureDetailDto {
  return {
    id: LECTURE_ID,
    title: "BGP Routing & Quorum",
    description: "Hinglish networking lecture.",
    languageHint: "HINGLISH",
    lectureDate: "2026-11-12",
    courseId: "00000000-0000-4000-8000-000000000101",
    courseCode: "CS401",
    courseTitle: "Computer Networks",
    semesterId: "00000000-0000-4000-8000-000000000201",
    semesterCode: "FALL26",
    semesterName: "Fall 2026",
    subjectId: "00000000-0000-4000-8000-000000000301",
    subjectCode: "CS401-A",
    subjectTitle: "Routing Protocols",
    ownerTeacherId: "00000000-0000-4000-8000-000000000002",
    ownerTeacherName: "Prof. Meera",
    processingStatus: "REVIEW_REQUIRED",
    publicationStatus: "DRAFT",
    publishedAt: null,
    durationMs: 45000,
    createdAt: "2026-11-13T00:00:00.000Z",
    updatedAt: "2026-11-13T00:00:00.000Z",
    assets: [
      {
        id: "00000000-0000-4000-8000-000000000801",
        kind: "ORIGINAL_AUDIO",
        mimeType: "audio/wav",
        originalFilename: "bgp.wav",
        sizeBytes: 2048,
        durationMs: 45000,
        createdAt: "2026-11-13T00:00:00.000Z",
      },
    ],
    permissions: {
      canEditContent: true,
      canPublish: true,
      canTrash: true,
      canStreamAudio: true,
    },
    ...overrides,
  };
}

function makeTranscript(): TranscriptDetailDto {
  return {
    lectureId: LECTURE_ID,
    version: {
      id: "11111111-1111-4000-8000-000000000001",
      lectureId: LECTURE_ID,
      versionNumber: 1,
      source: "MACHINE",
      status: "CURRENT",
      languageDetected: ["hi", "en"],
      languageMode: "HINGLISH",
      providerId: "mock-stt",
      modelId: "mock-v1",
      processingRunId: null,
      createdByUserId: null,
      createdAt: "2026-11-13T00:00:00.000Z",
    },
    speakers: [
      {
        id: "22222222-2222-4000-8000-000000000001",
        providerLabel: "SPEAKER_00",
        displayLabel: "Prof. Meera",
        speakerKind: "TEACHER",
        isPrimaryTeacher: true,
        referenceMatchMethod: "OWNER_PROFILE",
      },
    ],
    segments: [
      {
        id: "33333333-3333-4000-8000-000000000001",
        sequenceNumber: 0,
        startMs: 5000,
        endMs: 9000,
        text: "Yahan AS_PATH shortest hona zaroori hai.",
        languageCode: "hi-en",
        speakerId: "22222222-2222-4000-8000-000000000001",
        confidence: 0.95,
        isEdited: false,
        overlapGroup: null,
      },
    ],
  };
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("LectureDetailPage Milestone 8 publication, preview, exports & audio controls", () => {
  function renderPage() {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/lectures/${LECTURE_ID}`]}>
          <Routes>
            <Route path="/lectures/:lectureId" element={<LectureDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("allows teacher to preview as student, publish explicitly, and unpublish immediately", async () => {
    let lecture = makeLecture();
    const transcript = makeTranscript();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";

        if (url.endsWith(`/lectures/${LECTURE_ID}`) && method === "GET") {
          return jsonResponse(200, { data: lecture, meta: { requestId: "req-1" } });
        }
        if (url.endsWith(`/lectures/${LECTURE_ID}/processing`) && method === "GET") {
          return jsonResponse(200, {
            data: {
              lectureId: LECTURE_ID,
              processingStatus: lecture.processingStatus,
              latestRun: null,
              runs: [],
            },
            meta: { requestId: "req-2" },
          });
        }
        if (url.endsWith(`/lectures/${LECTURE_ID}/transcript`) && method === "GET") {
          return jsonResponse(200, { data: transcript, meta: { requestId: "req-3" } });
        }
        if (url.endsWith(`/lectures/${LECTURE_ID}/transcript/versions`) && method === "GET") {
          return jsonResponse(200, {
            data: { items: [transcript.version] },
            meta: { requestId: "req-4" },
          });
        }
        if (url.endsWith(`/lectures/${LECTURE_ID}/publish`) && method === "POST") {
          lecture = {
            ...lecture,
            publicationStatus: "PUBLISHED",
            processingStatus: "COMPLETED",
            publishedAt: "2026-11-13T01:00:00.000Z",
          };
          return jsonResponse(200, { data: lecture, meta: { requestId: "req-5" } });
        }
        if (url.endsWith(`/lectures/${LECTURE_ID}/unpublish`) && method === "POST") {
          lecture = {
            ...lecture,
            publicationStatus: "UNPUBLISHED",
          };
          return jsonResponse(200, { data: lecture, meta: { requestId: "req-6" } });
        }
        return jsonResponse(404, {
          error: { code: "NOT_FOUND", message: "Not found", requestId: "r" },
        });
      }),
    );

    renderPage();

    await screen.findByRole("heading", { name: "BGP Routing & Quorum" });
    expect(screen.getByRole("button", { name: "Publish Lecture" })).toBeEnabled();
    await screen.findByLabelText("Transcript text for segment 1");

    // Toggle Student Preview -> hides editor textarea and shows preview notice
    fireEvent.click(screen.getByRole("button", { name: "Preview as Student" }));
    expect(screen.getByText(/Student Preview Mode/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Transcript text for segment 1")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Exit Student Preview" }));
    await waitFor(() => {
      expect(screen.queryByText(/Student Preview Mode/)).not.toBeInTheDocument();
    });

    // Publish Lecture -> switches to Unpublish Lecture
    fireEvent.click(screen.getByRole("button", { name: "Publish Lecture" }));
    await screen.findByText(/Lecture published/);
    expect(screen.getByRole("button", { name: "Unpublish Lecture" })).toBeInTheDocument();

    // Unpublish Lecture -> immediate revocation banner
    fireEvent.click(screen.getByRole("button", { name: "Unpublish Lecture" }));
    await screen.findByText(/Lecture unpublished/);
    expect(screen.getByRole("button", { name: "Publish Lecture" })).toBeInTheDocument();
  });

  it("renders downloads and respects canStreamAudio flag for students", async () => {
    const lecture = makeLecture({
      publicationStatus: "PUBLISHED",
      processingStatus: "COMPLETED",
      permissions: {
        canEditContent: false,
        canPublish: false,
        canTrash: false,
        canStreamAudio: true,
      },
    });
    const transcript = makeTranscript();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.endsWith(`/lectures/${LECTURE_ID}`)) {
          return jsonResponse(200, { data: lecture, meta: { requestId: "r1" } });
        }
        if (url.endsWith(`/lectures/${LECTURE_ID}/processing`)) {
          return jsonResponse(200, {
            data: {
              lectureId: LECTURE_ID,
              processingStatus: "COMPLETED",
              latestRun: null,
              runs: [],
            },
            meta: { requestId: "r2" },
          });
        }
        if (url.endsWith(`/lectures/${LECTURE_ID}/transcript`)) {
          return jsonResponse(200, { data: transcript, meta: { requestId: "r3" } });
        }
        return jsonResponse(404, {
          error: { code: "NOT_FOUND", message: "Not found", requestId: "r" },
        });
      }),
    );

    const { container } = renderPage();

    await screen.findByText("Study Downloads");
    expect(screen.getByRole("link", { name: "TXT" })).toHaveAttribute(
      "href",
      `/api/v1/lectures/${LECTURE_ID}/exports/transcript?format=txt`,
    );
    expect(screen.getByRole("link", { name: "Markdown" })).toHaveAttribute(
      "href",
      `/api/v1/lectures/${LECTURE_ID}/exports/notes?format=md`,
    );
    expect(container.querySelector("audio")).toHaveAttribute(
      "src",
      `/api/v1/lectures/${LECTURE_ID}/audio`,
    );
    await screen.findByRole("button", { name: "Seek audio to 00:05" });
    expect(screen.queryByRole("button", { name: "Publish Lecture" })).not.toBeInTheDocument();
  });
});
