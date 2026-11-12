import {
  renderStructuredNotesToMarkdown,
  StructuredNotesContentSchema,
  type NotesGenerationLanguageMode,
  type StructuredNotesContent,
  type TranscriptLanguageMode,
  type TranscriptSpeakerKind,
} from "@slate/contracts";
export { renderStructuredNotesToMarkdown };
import {
  ProviderConfigurationError,
  ProviderTransientError,
  type ProviderCapabilities,
} from "./types.js";

export interface NotesPromptSegment {
  id: string;
  startMs: number;
  endMs: number;
  speakerLabel: string;
  speakerKind: TranscriptSpeakerKind;
  languageCode: string | null;
  text: string;
}

export interface NotesGenerationRequest {
  lectureTitle: string;
  subjectTitle?: string;
  languageMode: TranscriptLanguageMode;
  targetLanguageMode: NotesGenerationLanguageMode;
  segments: NotesPromptSegment[];
  promptRepairHint?: string;
}

export interface NotesGenerationRawResponse {
  providerId: string;
  modelId: string;
  rawText: string;
}

export interface NotesGenerationResult {
  providerId: string;
  modelId: string;
  content: StructuredNotesContent;
  renderedMarkdown: string;
  repairedOnRetry: boolean;
}

export interface NotesGenerationProvider {
  readonly capabilities: ProviderCapabilities;
  generateNotesRaw(request: NotesGenerationRequest): Promise<NotesGenerationRawResponse>;
}

export class NotesSchemaValidationError extends Error {
  readonly code = "NOTES_SCHEMA_INVALID";
  constructor(message: string) {
    super(message);
    this.name = "NotesSchemaValidationError";
  }
}

export function extractJsonObjectFromLlmText(rawText: string): unknown {
  // Strip any accidental reasoning blocks so CoT is never parsed or leaked.
  let cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const fencedMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fencedMatch && fencedMatch[1]) {
    cleaned = fencedMatch[1].trim();
  }
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  return JSON.parse(cleaned);
}

function normalizeAndValidateNotes(
  rawText: string,
  validSegmentIds: Set<string>,
): StructuredNotesContent {
  const parsed = extractJsonObjectFromLlmText(rawText);
  const validated = StructuredNotesContentSchema.parse(parsed);

  // Ensure every section reference traces only to actual segments of the transcript.
  return {
    ...validated,
    sections: validated.sections.map((section) => ({
      ...section,
      sourceSegmentIds: section.sourceSegmentIds.filter((id) => validSegmentIds.has(id)),
    })),
  };
}

export async function generateValidatedNotes(
  provider: NotesGenerationProvider,
  request: Omit<NotesGenerationRequest, "promptRepairHint">,
): Promise<NotesGenerationResult> {
  if (request.segments.length === 0) {
    throw new NotesSchemaValidationError(
      "Cannot generate structured notes from an empty transcript.",
    );
  }

  const validSegmentIds = new Set(request.segments.map((seg) => seg.id));

  const firstAttempt = await provider.generateNotesRaw(request);
  try {
    const content = normalizeAndValidateNotes(firstAttempt.rawText, validSegmentIds);
    return {
      providerId: firstAttempt.providerId,
      modelId: firstAttempt.modelId,
      content,
      renderedMarkdown: renderStructuredNotesToMarkdown(content),
      repairedOnRetry: false,
    };
  } catch (firstError) {
    const reason =
      firstError instanceof Error ? firstError.message.slice(0, 220) : "Invalid JSON structure";
    const repairAttempt = await provider.generateNotesRaw({
      ...request,
      promptRepairHint: `Previous output failed strict schema validation (${reason}). Respond ONLY with a valid JSON object matching schemaVersion=1.`,
    });

    try {
      const content = normalizeAndValidateNotes(repairAttempt.rawText, validSegmentIds);
      return {
        providerId: repairAttempt.providerId,
        modelId: repairAttempt.modelId,
        content,
        renderedMarkdown: renderStructuredNotesToMarkdown(content),
        repairedOnRetry: true,
      };
    } catch {
      throw new NotesSchemaValidationError(
        "Structured notes generation returned invalid output after repair retry.",
      );
    }
  }
}

function buildNotesPrompts(request: NotesGenerationRequest): { system: string; user: string } {
  const languageDirective =
    request.targetLanguageMode === "ENGLISH"
      ? "Write explanations in clear academic English while preserving technical terms and proper nouns from the lecture."
      : `Preserve the lecture's spoken language style (${request.languageMode}), keeping technical terms intact.`;

  const system = [
    "You convert an academic lecture transcript into grounded JSON study notes.",
    languageDirective,
    "Rules:",
    "- Do NOT invent definitions, examples, dates, or claims absent from the transcript.",
    "- If part of the lecture is ambiguous or incomplete, list it under unclearPoints instead of inventing facts.",
    "- Populate sourceSegmentIds using only exact UUIDs present in the input segments.",
    "- Output strictly one JSON object with schemaVersion: 1, title, overview, learningObjectives, sections (heading, summary, keyPoints, definitions, examples, sourceSegmentIds), importantTerms, recap, questionsForRevision, and optional unclearPoints.",
  ].join("\n");

  const transcriptLines = request.segments.map((seg) => {
    const ts = `${Math.floor(seg.startMs / 1000)}s`;
    return `[${seg.id}] (${ts}, ${seg.speakerLabel} [${seg.speakerKind}]): ${seg.text}`;
  });

  const userParts = [
    `Lecture Title: ${request.lectureTitle}`,
    ...(request.subjectTitle ? [`Subject: ${request.subjectTitle}`] : []),
    "",
    "Transcript:",
    ...transcriptLines,
  ];
  if (request.promptRepairHint) {
    userParts.push("", `REPAIR INSTRUCTION: ${request.promptRepairHint}`);
  }

  return { system, user: userParts.join("\n") };
}

async function fetchJsonChatCompletion(params: {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  extractText: (json: unknown) => string | undefined;
  fetchImpl?: typeof fetch;
}): Promise<string> {
  const doFetch = params.fetchImpl ?? fetch;
  const response = await doFetch(params.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...params.headers,
    },
    body: JSON.stringify(params.body),
  });

  if (response.status === 401 || response.status === 403) {
    throw new ProviderConfigurationError(
      `Notes provider authentication failed (${response.status}).`,
    );
  }
  if (response.status === 429 || response.status >= 500) {
    throw new ProviderTransientError(`Notes provider temporary failure (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    throw new ProviderTransientError(`Notes provider rejected request (HTTP ${response.status}).`);
  }

  const data = (await response.json()) as unknown;
  const text = params.extractText(data);
  if (!text) {
    throw new NotesSchemaValidationError("Notes provider returned an empty response body.");
  }
  return text;
}

export class OpenAiNotesProvider implements NotesGenerationProvider {
  readonly capabilities: ProviderCapabilities;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly fetchImpl?: typeof fetch;

  constructor(options: {
    apiKey: string;
    baseUrl?: string;
    model?: string;
    fetchImpl?: typeof fetch;
  }) {
    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl ?? "https://api.openai.com/v1").replace(/\/+$/, "");
    this.model = options.model ?? "gpt-4o-mini";
    this.fetchImpl = options.fetchImpl;
    this.capabilities = {
      providerId: "openai-notes",
      displayName: `OpenAI Notes (${this.model})`,
      providerKind: "LLM",
      modelId: this.model,
      supportedLanguages: ["hi", "en", "hinglish"],
      supportsDiarization: false,
      supportsWordTimestamps: false,
      supportsOverlap: false,
      maxChunkDurationSeconds: 7200,
      maxFileBytes: 25 * 1024 * 1024,
    };
  }

  async generateNotesRaw(request: NotesGenerationRequest): Promise<NotesGenerationRawResponse> {
    const prompts = buildNotesPrompts(request);
    const rawText = await fetchJsonChatCompletion({
      url: `${this.baseUrl}/chat/completions`,
      headers: { Authorization: `Bearer ${this.apiKey}` },
      body: {
        model: this.model,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: prompts.system },
          { role: "user", content: prompts.user },
        ],
      },
      extractText: (json) => {
        const parsed = json as { choices?: Array<{ message?: { content?: string } }> };
        return parsed.choices?.[0]?.message?.content;
      },
      fetchImpl: this.fetchImpl,
    });
    return {
      providerId: this.capabilities.providerId,
      modelId: this.model,
      rawText,
    };
  }
}

export class OllamaNotesProvider implements NotesGenerationProvider {
  readonly capabilities: ProviderCapabilities;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly fetchImpl?: typeof fetch;

  constructor(options: { baseUrl: string; model: string; fetchImpl?: typeof fetch }) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.model = options.model;
    this.fetchImpl = options.fetchImpl;
    this.capabilities = {
      providerId: "ollama-notes",
      displayName: `Ollama (${this.model})`,
      providerKind: "LLM",
      modelId: this.model,
      supportedLanguages: ["hi", "en", "hinglish"],
      supportsDiarization: false,
      supportsWordTimestamps: false,
      supportsOverlap: false,
      maxChunkDurationSeconds: 7200,
      maxFileBytes: 25 * 1024 * 1024,
    };
  }

  async generateNotesRaw(request: NotesGenerationRequest): Promise<NotesGenerationRawResponse> {
    const prompts = buildNotesPrompts(request);
    const rawText = await fetchJsonChatCompletion({
      url: `${this.baseUrl}/api/chat`,
      headers: {},
      body: {
        model: this.model,
        stream: false,
        format: "json",
        messages: [
          { role: "system", content: prompts.system },
          { role: "user", content: prompts.user },
        ],
      },
      extractText: (json) => {
        const parsed = json as { message?: { content?: string } };
        return parsed.message?.content;
      },
      fetchImpl: this.fetchImpl,
    });
    return {
      providerId: this.capabilities.providerId,
      modelId: this.model,
      rawText,
    };
  }
}

function clipText(text: string, maxLen = 220): string {
  const cleaned = text.trim().replace(/\s+/g, " ");
  if (cleaned.length <= maxLen) {
    return cleaned;
  }
  return `${cleaned.slice(0, maxLen - 3)}...`;
}

export class MockNotesProvider implements NotesGenerationProvider {
  readonly capabilities: ProviderCapabilities = {
    providerId: "mock-notes",
    displayName: "Deterministic Transcript-Grounded Mock Notes",
    providerKind: "LLM",
    modelId: "mock-grounded-notes-v1",
    supportedLanguages: ["hi", "en", "hinglish"],
    supportsDiarization: false,
    supportsWordTimestamps: false,
    supportsOverlap: false,
    maxChunkDurationSeconds: 7200,
    maxFileBytes: 500 * 1024 * 1024,
  };

  async generateNotesRaw(request: NotesGenerationRequest): Promise<NotesGenerationRawResponse> {
    const teacherOrMainSegments = request.segments.filter(
      (seg) => seg.speakerKind !== "STUDENT" && !seg.text.trim().endsWith("?"),
    );
    const questionSegments = request.segments.filter(
      (seg) => seg.speakerKind === "STUDENT" || seg.text.trim().endsWith("?"),
    );

    const coreSegments =
      teacherOrMainSegments.length > 0 ? teacherOrMainSegments : request.segments;
    const overviewPrefix =
      request.targetLanguageMode === "ENGLISH"
        ? `Study summary for "${request.lectureTitle}" based directly on ${request.segments.length} transcript segments: `
        : `Lecture summary for "${request.lectureTitle}" (${request.languageMode}): `;

    const overview = `${overviewPrefix}${clipText(coreSegments.map((s) => s.text).join(" "), 320)}`;

    const learningObjectives = coreSegments
      .slice(0, 3)
      .map((s) => `Understand ${clipText(s.text, 120)}`);

    const sections: StructuredNotesContent["sections"] = [
      {
        heading:
          request.languageMode === "HINDI" && request.targetLanguageMode === "SOURCE"
            ? "मुख्य व्याख्या (Core Concepts)"
            : "Core Lecture Explanation",
        summary: clipText(coreSegments.map((s) => s.text).join(" "), 500),
        keyPoints: coreSegments
          .slice(0, 6)
          .map((s) => `${s.speakerLabel}: ${clipText(s.text, 180)}`),
        definitions: [],
        examples: coreSegments
          .filter((s) => /example|जैसे|for instance|मान लीजिए/i.test(s.text))
          .slice(0, 4)
          .map((s) => clipText(s.text, 200)),
        sourceSegmentIds: coreSegments.map((s) => s.id),
      },
    ];

    if (questionSegments.length > 0) {
      const qaIndices = new Set<string>();
      const qaKeyPoints: string[] = [];
      for (const qSeg of questionSegments.slice(0, 6)) {
        qaIndices.add(qSeg.id);
        qaKeyPoints.push(`Question (${qSeg.speakerLabel}): ${clipText(qSeg.text, 180)}`);
        const qIdx = request.segments.findIndex((s) => s.id === qSeg.id);
        const followUp = qIdx >= 0 ? request.segments[qIdx + 1] : undefined;
        if (followUp && followUp.speakerKind !== "STUDENT") {
          qaIndices.add(followUp.id);
          qaKeyPoints.push(`Answer (${followUp.speakerLabel}): ${clipText(followUp.text, 180)}`);
        }
      }

      sections.push({
        heading: "Student Questions & Clarifications",
        summary:
          "Key questions raised by students during the lecture and the corresponding teacher explanations.",
        keyPoints: qaKeyPoints,
        definitions: [],
        examples: [],
        sourceSegmentIds: [...qaIndices],
      });
    }

    const recap = [
      ...coreSegments.slice(-2).map((s) => clipText(s.text, 160)),
      ...(questionSegments.length > 0
        ? [`Addressed ${questionSegments.length} classroom question(s) in detail.`]
        : []),
    ];

    const questionsForRevision =
      questionSegments.length > 0
        ? questionSegments.slice(0, 4).map((q) => clipText(q.text, 180))
        : [`Review and summarize the main points of "${request.lectureTitle}".`];

    const content: StructuredNotesContent = {
      schemaVersion: 1,
      title: request.lectureTitle,
      overview,
      learningObjectives,
      sections,
      importantTerms: [],
      recap,
      questionsForRevision,
    };

    return {
      providerId: this.capabilities.providerId,
      modelId: this.capabilities.modelId,
      rawText: JSON.stringify(content),
    };
  }
}
