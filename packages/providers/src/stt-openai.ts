import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  DEPRECATED_PROVIDER_MODELS,
  ProviderConfigurationError,
  ProviderTransientError,
  type ChunkTranscriptionRequest,
  type ChunkTranscriptionResult,
  type ProviderCapabilities,
  type TranscriptionProvider,
} from "./types.js";

const openAiVerboseResponseSchema = z.object({
  text: z.string().default(""),
  language: z.string().optional(),
  segments: z
    .array(
      z.object({
        start: z.number(),
        end: z.number(),
        text: z.string(),
        avg_logprob: z.number().optional(),
      }),
    )
    .optional(),
});

export interface OpenAiSttOptions {
  apiKey: string;
  baseUrl: string;
  model: string;
  fetchImpl?: typeof fetch;
}

export class OpenAiTranscriptionProvider implements TranscriptionProvider {
  readonly capabilities: ProviderCapabilities;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: OpenAiSttOptions) {
    if (!options.apiKey || options.apiKey.trim() === "") {
      throw new ProviderConfigurationError("OPENAI_API_KEY is required when STT_PROVIDER=openai.");
    }
    if (DEPRECATED_PROVIDER_MODELS.has(options.model)) {
      throw new ProviderConfigurationError(
        `Model "${options.model}" is deprecated and cannot be used in Slate.`,
      );
    }
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.capabilities = {
      providerId: "openai-stt",
      displayName: `OpenAI Transcription (${options.model})`,
      providerKind: "STT",
      modelId: options.model,
      supportedLanguages: ["hi", "en", "hinglish"],
      supportsDiarization: false,
      supportsWordTimestamps: true,
      supportsOverlap: false,
      maxChunkDurationSeconds: 1200,
      maxFileBytes: 25 * 1024 * 1024,
    };
  }

  async transcribeChunk(request: ChunkTranscriptionRequest): Promise<ChunkTranscriptionResult> {
    const audioBytes = await fs.readFile(request.chunkFilePath);
    const form = new FormData();
    form.append(
      "file",
      new Blob([audioBytes], { type: "audio/wav" }),
      path.basename(request.chunkFilePath),
    );
    form.append("model", this.options.model);
    form.append("response_format", "verbose_json");

    if (request.languageHint === "EN") {
      form.append("language", "en");
    } else if (request.languageHint === "HI") {
      form.append("language", "hi");
    }

    const hints = [
      "Near-verbatim classroom lecture.",
      "Preserve spoken Hindi (Devanagari), English technical terms, code identifiers, and Hinglish code-switching accurately without translating.",
    ];
    if (request.vocabularyHints && request.vocabularyHints.length > 0) {
      hints.push(`Domain terms: ${request.vocabularyHints.slice(0, 20).join(", ")}.`);
    }
    if (request.priorContextText && request.priorContextText.trim() !== "") {
      hints.push(request.priorContextText.trim().slice(-240));
    }
    form.append("prompt", hints.join(" "));

    const endpoint = `${this.options.baseUrl.replace(/\/+$/, "")}/audio/transcriptions`;
    let response: Response;
    try {
      response = await this.fetchImpl(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.options.apiKey}`,
        },
        body: form,
      });
    } catch (error) {
      throw new ProviderTransientError(
        error instanceof Error
          ? `Network error contacting STT provider: ${error.message}`
          : "STT network error",
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new ProviderTransientError(`STT provider returned temporary HTTP ${response.status}`);
    }
    if (!response.ok) {
      throw new ProviderConfigurationError(
        `STT provider rejected request with HTTP ${response.status}`,
      );
    }

    const rawJson = await response.json();
    const parsed = openAiVerboseResponseSchema.parse(rawJson);

    const segments =
      parsed.segments && parsed.segments.length > 0
        ? parsed.segments.map((seg) => ({
            startMs: Math.max(0, Math.round(seg.start * 1000)),
            endMs: Math.max(0, Math.round(seg.end * 1000)),
            text: seg.text,
            languageCode: parsed.language ?? null,
            confidence:
              seg.avg_logprob !== undefined
                ? Math.max(0, Math.min(1, Math.exp(seg.avg_logprob)))
                : null,
          }))
        : parsed.text.trim() !== ""
          ? [
              {
                startMs: 0,
                endMs: Math.max(100, request.chunkDurationMs),
                text: parsed.text,
                languageCode: parsed.language ?? null,
                confidence: null,
              },
            ]
          : [];

    return {
      providerId: this.capabilities.providerId,
      modelId: this.capabilities.modelId,
      detectedLanguages: parsed.language ? [parsed.language.toLowerCase()] : [],
      segments,
    };
  }
}
