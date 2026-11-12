import { describe, expect, it, vi } from "vitest";
import {
  generateValidatedNotes,
  MockNotesProvider,
  NotesSchemaValidationError,
  OllamaNotesProvider,
  OpenAiNotesProvider,
} from "./notes.js";

describe("Milestone 7 structured notes generation providers & Zod repair retry", () => {
  const seg1 = "11111111-1111-4000-8000-000000000001";
  const seg2 = "11111111-1111-4000-8000-000000000002";
  const seg3 = "11111111-1111-4000-8000-000000000003";

  it("MockNotesProvider generates grounded structured notes in Hinglish/Hindi including student Q&A and valid segment IDs", async () => {
    const provider = new MockNotesProvider();
    const res = await generateValidatedNotes(provider, {
      lectureTitle: "Database Normalization",
      subjectTitle: "DBMS",
      languageMode: "HINGLISH",
      targetLanguageMode: "SOURCE",
      segments: [
        {
          id: seg1,
          startMs: 0,
          endMs: 3000,
          speakerLabel: "Prof. Verma",
          speakerKind: "TEACHER",
          languageCode: "hi-en",
          text: "Aaj hum 1NF aur 2NF normalization padhenge.",
        },
        {
          id: seg2,
          startMs: 3100,
          endMs: 5200,
          speakerLabel: "Student 1",
          speakerKind: "STUDENT",
          languageCode: "hi-en",
          text: "Sir, partial dependency kya hoti hai?",
        },
        {
          id: seg3,
          startMs: 5300,
          endMs: 9000,
          speakerLabel: "Prof. Verma",
          speakerKind: "TEACHER",
          languageCode: "hi",
          text: "जब कोई non-key attribute candidate key के केवल हिस्से पर depend करे, for example composite key (A, B).",
        },
      ],
    });

    expect(res.repairedOnRetry).toBe(false);
    expect(res.content.schemaVersion).toBe(1);
    expect(res.content.sections.length).toBeGreaterThanOrEqual(2);
    expect(res.content.sections[1]!.heading).toContain("Student Questions");
    expect(res.content.sections[1]!.sourceSegmentIds).toEqual([seg2, seg3]);
    expect(res.renderedMarkdown).toContain("# Database Normalization");
    expect(res.renderedMarkdown).toContain("Student Questions & Clarifications");
  });

  it("OpenAiNotesProvider retries once on malformed output, strips CoT blocks, filters unknown segment UUIDs, and fails safely if still invalid", async () => {
    const unknownUuid = "99999999-9999-4000-8000-000000000999";
    let callCount = 0;
    const repairFetch = vi.fn(async () => {
      callCount++;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "{ broken json without closing" } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: `<think>hidden chain of thought</think>
\`\`\`json
{
  "schemaVersion": 1,
  "title": "DBMS Normalization",
  "overview": "Explained functional dependencies and 2NF.",
  "learningObjectives": ["Understand 2NF"],
  "sections": [
    {
      "heading": "2NF Rules",
      "summary": "Remove partial dependencies.",
      "keyPoints": ["Check composite keys"],
      "definitions": [{"term": "2NF", "definition": "In 1NF with no partial dependency."}],
      "examples": ["(StudentId, CourseId) -> Grade"],
      "sourceSegmentIds": ["${seg1}", "${unknownUuid}"]
    }
  ],
  "importantTerms": [{"term": "2NF", "explanation": "Eliminates partial dependency."}],
  "recap": ["Ensure full functional dependency."],
  "questionsForRevision": ["What makes a relation fail 2NF?"]
}
\`\`\``,
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const openAi = new OpenAiNotesProvider({
      apiKey: "sk-test-notes",
      fetchImpl: repairFetch as unknown as typeof fetch,
    });

    const result = await generateValidatedNotes(openAi, {
      lectureTitle: "DBMS Normalization",
      languageMode: "ENGLISH",
      targetLanguageMode: "ENGLISH",
      segments: [
        {
          id: seg1,
          startMs: 0,
          endMs: 3000,
          speakerLabel: "Prof",
          speakerKind: "TEACHER",
          languageCode: "en",
          text: "2NF eliminates partial dependencies.",
        },
      ],
    });

    expect(repairFetch).toHaveBeenCalledTimes(2);
    expect(result.repairedOnRetry).toBe(true);
    expect(result.content.sections[0]!.sourceSegmentIds).toEqual([seg1]);
    expect(result.renderedMarkdown).not.toContain("hidden chain of thought");

    // Twice invalid -> raises NotesSchemaValidationError cleanly without leaking raw text
    const alwaysBroken = new OpenAiNotesProvider({
      apiKey: "sk-test-notes",
      fetchImpl: vi.fn(
        async () =>
          new Response(JSON.stringify({ choices: [{ message: { content: "not json" } }] }), {
            status: 200,
          }),
      ) as unknown as typeof fetch,
    });
    await expect(
      generateValidatedNotes(alwaysBroken, {
        lectureTitle: "Test",
        languageMode: "ENGLISH",
        targetLanguageMode: "SOURCE",
        segments: [
          {
            id: seg1,
            startMs: 0,
            endMs: 1000,
            speakerLabel: "Prof",
            speakerKind: "TEACHER",
            languageCode: "en",
            text: "Hello",
          },
        ],
      }),
    ).rejects.toBeInstanceOf(NotesSchemaValidationError);
  });

  it("OllamaNotesProvider calls /api/chat and returns validated structured notes", async () => {
    const fetchOk = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            message: {
              content: JSON.stringify({
                schemaVersion: 1,
                title: "OS Paging",
                overview: "Overview of paging.",
                learningObjectives: [],
                sections: [
                  {
                    heading: "Page Tables",
                    summary: "Maps virtual pages to frames.",
                    keyPoints: ["TLB caches page table entries"],
                    definitions: [],
                    examples: [],
                    sourceSegmentIds: [seg1],
                  },
                ],
                importantTerms: [],
                recap: ["Use TLB to speed up translation."],
                questionsForRevision: [],
              }),
            },
          }),
          { status: 200 },
        ),
    );

    const ollama = new OllamaNotesProvider({
      baseUrl: "http://127.0.0.1:11434",
      model: "llama3.1:8b",
      fetchImpl: fetchOk as unknown as typeof fetch,
    });

    const out = await generateValidatedNotes(ollama, {
      lectureTitle: "OS Paging",
      languageMode: "ENGLISH",
      targetLanguageMode: "ENGLISH",
      segments: [
        {
          id: seg1,
          startMs: 0,
          endMs: 2500,
          speakerLabel: "Instructor",
          speakerKind: "TEACHER",
          languageCode: "en",
          text: "Page tables map virtual pages to physical frames.",
        },
      ],
    });
    expect(out.providerId).toBe("ollama-notes");
    expect(out.content.sections[0]!.heading).toBe("Page Tables");
  });
});
