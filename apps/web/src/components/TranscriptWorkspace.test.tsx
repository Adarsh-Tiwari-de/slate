import type { TranscriptDetailDto } from "@slate/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TranscriptWorkspace } from "./TranscriptWorkspace";

function makeTranscript(overrides?: {
  versionNumber?: number;
  versionId?: string;
  source?: "MACHINE" | "TEACHER_EDIT";
  status?: "CURRENT" | "SUPERSEDED";
  segment1Text?: string;
  segment1Edited?: boolean;
  speaker2Label?: string;
  speaker2Kind?: "UNKNOWN" | "STUDENT";
}): TranscriptDetailDto {
  const versionId = overrides?.versionId ?? "11111111-1111-4000-8000-000000000001";
  const speaker1Id = "22222222-2222-4000-8000-000000000001";
  const speaker2Id = "22222222-2222-4000-8000-000000000002";

  return {
    lectureId: "00000000-0000-4000-8000-000000000900",
    version: {
      id: versionId,
      lectureId: "00000000-0000-4000-8000-000000000900",
      versionNumber: overrides?.versionNumber ?? 1,
      source: overrides?.source ?? "MACHINE",
      status: overrides?.status ?? "CURRENT",
      languageDetected: ["hi", "en"],
      languageMode: "HINGLISH",
      providerId: "mock-stt",
      modelId: "mock-fixture-v1",
      processingRunId: null,
      createdByUserId: null,
      createdAt: "2026-11-13T00:00:00.000Z",
    },
    speakers: [
      {
        id: speaker1Id,
        providerLabel: "SPEAKER_00",
        displayLabel: "Prof. Meera",
        speakerKind: "TEACHER",
        isPrimaryTeacher: true,
        referenceMatchMethod: "OWNER_PROFILE",
      },
      {
        id: speaker2Id,
        providerLabel: "SPEAKER_01",
        displayLabel: overrides?.speaker2Label ?? "Speaker 2",
        speakerKind: overrides?.speaker2Kind ?? "UNKNOWN",
        isPrimaryTeacher: false,
        referenceMatchMethod: null,
      },
    ],
    segments: [
      {
        id: "33333333-3333-4000-8000-000000000001",
        sequenceNumber: 0,
        startMs: 0,
        endMs: 4200,
        text: overrides?.segment1Text ?? "Aaj hum consensus protocol padhenge.",
        languageCode: "hi-en",
        speakerId: speaker1Id,
        confidence: 0.94,
        isEdited: overrides?.segment1Edited ?? false,
        overlapGroup: null,
      },
      {
        id: "33333333-3333-4000-8000-000000000002",
        sequenceNumber: 1,
        startMs: 4300,
        endMs: 7900,
        text: "क्या quorum always majority होता है?",
        languageCode: "hi",
        speakerId: speaker2Id,
        confidence: 0.88,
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

describe("TranscriptWorkspace UI", () => {
  const lectureId = "00000000-0000-4000-8000-000000000900";

  function renderWorkspace(canEdit: boolean) {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <TranscriptWorkspace
          lectureId={lectureId}
          processingStatus="REVIEW_REQUIRED"
          canEdit={canEdit}
        />
      </QueryClientProvider>,
    );
  }

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("supports search filtering, editing segments into a new version, renaming speakers, and handling 409 VERSION_CONFLICT", async () => {
    let currentTranscript = makeTranscript();
    const history = [currentTranscript.version];
    let conflictOnNextSave = false;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url.endsWith(`/lectures/${lectureId}/transcript`) && method === "GET") {
        return jsonResponse(200, { data: currentTranscript, meta: { requestId: "req-1" } });
      }
      if (url.endsWith(`/lectures/${lectureId}/transcript/versions`) && method === "GET") {
        return jsonResponse(200, { data: { items: history }, meta: { requestId: "req-2" } });
      }
      if (url.endsWith(`/lectures/${lectureId}/transcript/versions`) && method === "POST") {
        if (conflictOnNextSave) {
          conflictOnNextSave = false;
          return jsonResponse(409, {
            error: {
              code: "VERSION_CONFLICT",
              message: "Conflict: newer version exists.",
              requestId: "req-3",
            },
          });
        }
        currentTranscript = makeTranscript({
          versionNumber: 2,
          versionId: "11111111-1111-4000-8000-000000000002",
          source: "TEACHER_EDIT",
          segment1Text: "Aaj hum Raft consensus protocol padhenge.",
          segment1Edited: true,
        });
        history.unshift(currentTranscript.version);
        return jsonResponse(201, { data: currentTranscript, meta: { requestId: "req-4" } });
      }
      if (url.includes(`/lectures/${lectureId}/transcript/speakers/`) && method === "PATCH") {
        currentTranscript = makeTranscript({
          versionNumber: 3,
          versionId: "11111111-1111-4000-8000-000000000003",
          source: "TEACHER_EDIT",
          segment1Text: "Aaj hum Raft consensus protocol padhenge.",
          segment1Edited: true,
          speaker2Label: "Priya (Student)",
          speaker2Kind: "STUDENT",
        });
        history.unshift(currentTranscript.version);
        return jsonResponse(200, { data: currentTranscript, meta: { requestId: "req-5" } });
      }
      return jsonResponse(404, {
        error: { code: "NOT_FOUND", message: "Not found", requestId: "r" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWorkspace(true);

    await screen.findByText(/Mock mode/);
    expect(screen.getByText(/v1 • CURRENT/)).toBeInTheDocument();

    // Filter transcript by Devanagari/Hindi word
    fireEvent.change(screen.getByLabelText("Search transcript"), { target: { value: "quorum" } });
    expect(screen.getByText("Showing 1 of 2 segments")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search transcript"), { target: { value: "" } });

    // Edit segment 1 -> unsaved badge appears -> simulate 409 conflict first -> reload -> edit & save v2
    const seg1Textarea = screen.getByLabelText("Transcript text for segment 1");
    fireEvent.change(seg1Textarea, {
      target: { value: "Aaj hum Raft consensus protocol padhenge." },
    });
    expect(screen.getByText("Unsaved changes (1)")).toBeInTheDocument();

    conflictOnNextSave = true;
    fireEvent.click(screen.getByRole("button", { name: "Save new transcript version" }));
    await screen.findByText(/A newer transcript version exists/);
    fireEvent.click(screen.getByRole("button", { name: "Reload latest version" }));

    await waitFor(() => {
      expect(screen.queryByText(/A newer transcript version exists/)).not.toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("Transcript text for segment 1"), {
      target: { value: "Aaj hum Raft consensus protocol padhenge." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save new transcript version" }));

    await screen.findByText("Saved transcript v2.");
    expect(screen.getByText("Edited")).toBeInTheDocument();

    // Rename Speaker 2 to Student in speaker drawer -> creates v3
    fireEvent.click(screen.getByRole("button", { name: /Manage Speakers/ }));
    fireEvent.change(screen.getByLabelText("Speaker label for SPEAKER_01"), {
      target: { value: "Priya (Student)" },
    });
    fireEvent.change(screen.getByLabelText("Speaker role for SPEAKER_01"), {
      target: { value: "STUDENT" },
    });
    const saveSpeakerButtons = screen.getAllByRole("button", { name: "Save speaker" });
    fireEvent.click(saveSpeakerButtons[1]!);

    await screen.findByText("Updated speakers (now v3).");
  });

  it("renders read-only view for students without editing controls", async () => {
    const transcript = makeTranscript();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(200, { data: transcript, meta: { requestId: "req-s" } })),
    );

    renderWorkspace(false);

    await screen.findByText("Aaj hum consensus protocol padhenge.");
    expect(screen.queryByRole("button", { name: /Manage Speakers/ })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Save new transcript version" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Transcript text for segment 1")).not.toBeInTheDocument();
  });
});
