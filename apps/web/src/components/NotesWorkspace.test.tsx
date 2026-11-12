import { type NotesDetailDto, renderStructuredNotesToMarkdown } from "@slate/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotesWorkspace } from "./NotesWorkspace";

function makeNotes(overrides?: {
  versionNumber?: number;
  versionId?: string;
  transcriptVersionNumber?: number;
  source?: "MACHINE" | "TEACHER_EDIT" | "REPROCESS";
  status?: "DRAFT" | "CURRENT" | "SUPERSEDED";
  providerId?: string | null;
  title?: string;
}): NotesDetailDto {
  const content = {
    schemaVersion: 1 as const,
    title: overrides?.title ?? "Raft Consensus & Quorum Rules",
    overview: "Introduces leader election and majority quorum rules in Hindi and English.",
    learningObjectives: ["Explain why odd cluster sizes help availability."],
    sections: [
      {
        heading: "Quorum & Student Question",
        summary: "Priya asked why five nodes survive two failures.",
        keyPoints: ["Quorum = floor(N / 2) + 1."],
        definitions: [{ term: "Quorum", definition: "Strict majority of cluster nodes." }],
        examples: ["Cluster of 5 tolerates 2 crashed followers."],
        sourceSegmentIds: ["33333333-3333-4000-8000-000000000001"],
      },
    ],
    importantTerms: [
      { term: "Split Brain", explanation: "Dual leaders prevented by majority voting." },
    ],
    recap: ["Majority voting ensures at most one leader per term."],
    questionsForRevision: ["What is the minimum quorum for a 7-node cluster?"],
  };

  return {
    lectureId: "00000000-0000-4000-8000-000000000901",
    version: {
      id: overrides?.versionId ?? "44444444-4444-4000-8000-000000000001",
      lectureId: "00000000-0000-4000-8000-000000000901",
      transcriptVersionId: "11111111-1111-4000-8000-000000000001",
      transcriptVersionNumber: overrides?.transcriptVersionNumber ?? 2,
      versionNumber: overrides?.versionNumber ?? 1,
      source: overrides?.source ?? "MACHINE",
      status: overrides?.status ?? "CURRENT",
      languageMode: "HINGLISH",
      schemaVersion: 1,
      providerId: overrides?.providerId !== undefined ? overrides.providerId : "mock-notes",
      modelId: "mock-notes-v1",
      processingRunId: null,
      createdByUserId: null,
      createdAt: "2026-11-13T00:00:00.000Z",
    },
    content,
    renderedMarkdown: renderStructuredNotesToMarkdown(content),
  };
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("NotesWorkspace UI", () => {
  const lectureId = "00000000-0000-4000-8000-000000000901";

  function renderWorkspace(canEdit: boolean) {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <NotesWorkspace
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

  it("supports editing structured notes, handling 409 VERSION_CONFLICT, student preview, and overwrite confirmation", async () => {
    let currentNotes = makeNotes();
    const history = [currentNotes.version];
    let conflictOnNextSave = true;
    const generateCalls: Array<{ targetLanguageMode?: string; confirmOverwriteEdited?: boolean }> =
      [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url.endsWith(`/lectures/${lectureId}/notes`) && method === "GET") {
        return jsonResponse(200, { data: currentNotes, meta: { requestId: "req-1" } });
      }
      if (url.endsWith(`/lectures/${lectureId}/notes/versions`) && method === "GET") {
        return jsonResponse(200, { data: { items: history }, meta: { requestId: "req-2" } });
      }
      if (url.endsWith(`/lectures/${lectureId}/notes/versions`) && method === "POST") {
        if (conflictOnNextSave) {
          conflictOnNextSave = false;
          return jsonResponse(409, {
            error: {
              code: "VERSION_CONFLICT",
              message: "Conflict: newer notes version exists.",
              requestId: "req-3",
            },
          });
        }
        const parsedBody = JSON.parse(String(init?.body ?? "{}")) as {
          content: NotesDetailDto["content"];
        };
        currentNotes = {
          ...makeNotes({
            versionNumber: 2,
            versionId: "44444444-4444-4000-8000-000000000002",
            source: "TEACHER_EDIT",
            providerId: null,
            title: parsedBody.content.title,
          }),
          content: parsedBody.content,
          renderedMarkdown: renderStructuredNotesToMarkdown(parsedBody.content),
        };
        history.unshift(currentNotes.version);
        return jsonResponse(201, { data: currentNotes, meta: { requestId: "req-4" } });
      }
      if (url.endsWith(`/lectures/${lectureId}/notes/generate`) && method === "POST") {
        const parsedBody = JSON.parse(String(init?.body ?? "{}")) as {
          targetLanguageMode?: string;
          confirmOverwriteEdited?: boolean;
        };
        generateCalls.push(parsedBody);
        return jsonResponse(202, {
          data: {
            lectureId,
            processingStatus: "QUEUED",
            latestRun: null,
            runs: [],
          },
          meta: { requestId: "req-5" },
        });
      }
      return jsonResponse(404, {
        error: { code: "NOT_FOUND", message: "Not found", requestId: "r" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWorkspace(true);

    await screen.findByText("Mock mode");
    expect(screen.getByText("Generated from transcript version v2")).toBeInTheDocument();

    const titleInput = screen.getByLabelText("Notes Title");
    fireEvent.change(titleInput, { target: { value: "Raft Consensus — Revised" } });
    expect(screen.getByText("Unsaved edits")).toBeInTheDocument();

    // First save hits 409 VERSION_CONFLICT
    fireEvent.click(screen.getByRole("button", { name: "Save new version" }));
    await screen.findByText(/A newer notes version exists/);

    fireEvent.click(screen.getByRole("button", { name: "Reload latest version" }));
    await waitFor(() => {
      expect(screen.queryByText(/A newer notes version exists/)).not.toBeInTheDocument();
    });

    // Re-apply edit + save as v2 (TEACHER_EDIT)
    fireEvent.change(screen.getByLabelText("Notes Title"), {
      target: { value: "Raft Consensus — Revised" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save new version" }));
    await screen.findByText("Saved notes v2.");

    // Switch to Student Preview and check markdown view
    fireEvent.click(screen.getByRole("button", { name: "Preview Student View" }));
    expect(screen.getByRole("heading", { name: "Raft Consensus — Revised" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "View Markdown" }));
    expect(screen.getByText(/# Raft Consensus — Revised/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit Notes" }));

    // Trigger Regenerate on TEACHER_EDIT -> must prompt for explicit overwrite confirmation
    fireEvent.change(screen.getByLabelText("Target notes language"), {
      target: { value: "ENGLISH" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Regenerate notes" }));
    await screen.findByText(/Current notes were edited by a teacher/);
    expect(generateCalls).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Confirm overwrite & regenerate" }));
    await screen.findByText(/Queued asynchronous notes regeneration/);
    expect(generateCalls).toEqual([
      {
        targetLanguageMode: "ENGLISH",
        confirmOverwriteEdited: true,
      },
    ]);
  });

  it("renders read-only student study view without edit or regenerate controls", async () => {
    const notes = makeNotes();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(200, { data: notes, meta: { requestId: "req-s" } })),
    );

    renderWorkspace(false);

    await screen.findByRole("heading", { name: "Raft Consensus & Quorum Rules" });
    expect(screen.getByText("Generated from transcript version v2")).toBeInTheDocument();
    expect(screen.getByText("Mock mode")).toBeInTheDocument();
    expect(screen.queryByLabelText("Notes Title")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save new version" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Regenerate notes" })).not.toBeInTheDocument();
  });
});
