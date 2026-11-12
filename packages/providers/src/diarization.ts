import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  ProviderConfigurationError,
  ProviderTransientError,
  type DiarizationProvider,
  type DiarizationRequest,
  type DiarizationResult,
  type ProviderCapabilities,
} from "./types.js";

const httpDiarizationResponseSchema = z.object({
  turns: z.array(
    z.object({
      speakerLabel: z.string().min(1),
      startMs: z.number().int().nonnegative(),
      endMs: z.number().int().nonnegative(),
      confidence: z.number().min(0).max(1).nullable().optional(),
    }),
  ),
});

export class NoopDiarizationProvider implements DiarizationProvider {
  readonly capabilities: ProviderCapabilities = {
    providerId: "none",
    displayName: "No Diarization (Unknown Speakers)",
    providerKind: "DIARIZATION",
    modelId: "none",
    supportedLanguages: ["hi", "en", "hinglish"],
    supportsDiarization: false,
    supportsWordTimestamps: false,
    supportsOverlap: false,
    maxChunkDurationSeconds: 7200,
    maxFileBytes: 524_288_000,
  };

  async diarize(_request: DiarizationRequest): Promise<DiarizationResult> {
    return {
      providerId: this.capabilities.providerId,
      modelId: this.capabilities.modelId,
      supported: false,
      turns: [],
    };
  }
}

export class HttpDiarizationProvider implements DiarizationProvider {
  readonly capabilities: ProviderCapabilities = {
    providerId: "pyannote-http",
    displayName: "Pyannote / HTTP Diarization Service",
    providerKind: "DIARIZATION",
    modelId: "pyannote-speaker-diarization-3.1",
    supportedLanguages: ["hi", "en", "hinglish"],
    supportsDiarization: true,
    supportsWordTimestamps: false,
    supportsOverlap: true,
    maxChunkDurationSeconds: 7200,
    maxFileBytes: 524_288_000,
  };

  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly serviceUrl: string,
    fetchImpl?: typeof fetch,
  ) {
    if (!serviceUrl || serviceUrl.trim() === "") {
      throw new ProviderConfigurationError(
        "DIARIZATION_SERVICE_URL is required when DIARIZATION_PROVIDER=pyannote_http.",
      );
    }
    this.fetchImpl = fetchImpl ?? fetch;
  }

  async diarize(request: DiarizationRequest): Promise<DiarizationResult> {
    const bytes = await fs.readFile(request.audioFilePath);
    const form = new FormData();
    form.append(
      "file",
      new Blob([bytes], { type: "audio/wav" }),
      path.basename(request.audioFilePath),
    );

    let response: Response;
    try {
      response = await this.fetchImpl(this.serviceUrl, {
        method: "POST",
        body: form,
      });
    } catch (error) {
      throw new ProviderTransientError(
        error instanceof Error
          ? `Failed reaching diarization service: ${error.message}`
          : "Diarization network error",
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new ProviderTransientError(`Diarization service HTTP ${response.status}`);
    }
    if (!response.ok) {
      throw new ProviderConfigurationError(
        `Diarization service rejected request HTTP ${response.status}`,
      );
    }

    const parsed = httpDiarizationResponseSchema.parse(await response.json());
    return {
      providerId: this.capabilities.providerId,
      modelId: this.capabilities.modelId,
      supported: true,
      turns: parsed.turns,
    };
  }
}
