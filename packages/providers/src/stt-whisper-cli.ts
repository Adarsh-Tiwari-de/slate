import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import {
  ProviderTransientError,
  type ChunkTranscriptionRequest,
  type ChunkTranscriptionResult,
  type ProviderCapabilities,
  type TranscriptionProvider,
} from "./types.js";

const execFileAsync = promisify(execFile);

const whisperJsonSchema = z.object({
  text: z.string().default(""),
  language: z.string().optional(),
  segments: z
    .array(
      z.object({
        start: z.number(),
        end: z.number(),
        text: z.string(),
      }),
    )
    .default([]),
});

export class WhisperCliTranscriptionProvider implements TranscriptionProvider {
  readonly capabilities: ProviderCapabilities;

  constructor(
    private readonly executablePath: string,
    private readonly modelName: string,
  ) {
    this.capabilities = {
      providerId: "whisper-cli",
      displayName: `Local Whisper CLI (${modelName})`,
      providerKind: "STT",
      modelId: modelName,
      supportedLanguages: ["hi", "en", "hinglish"],
      supportsDiarization: false,
      supportsWordTimestamps: true,
      supportsOverlap: false,
      maxChunkDurationSeconds: 1800,
      maxFileBytes: 500 * 1024 * 1024,
    };
  }

  async transcribeChunk(request: ChunkTranscriptionRequest): Promise<ChunkTranscriptionResult> {
    const outDir = await fs.mkdtemp(path.join(os.tmpdir(), "slate-whisper-out-"));
    try {
      const args = [
        request.chunkFilePath,
        "--model",
        this.modelName,
        "--output_format",
        "json",
        "--output_dir",
        outDir,
      ];
      if (request.languageHint === "EN") {
        args.push("--language", "English");
      } else if (request.languageHint === "HI") {
        args.push("--language", "Hindi");
      }

      try {
        await execFileAsync(this.executablePath, args, { timeout: 600_000 });
      } catch (error) {
        throw new ProviderTransientError(
          error instanceof Error
            ? `Local Whisper CLI failed: ${error.message}`
            : "Whisper CLI failed",
        );
      }

      const stem = path.parse(request.chunkFilePath).name;
      const jsonPath = path.join(outDir, `${stem}.json`);
      const content = await fs.readFile(jsonPath, "utf8");
      const parsed = whisperJsonSchema.parse(JSON.parse(content));

      return {
        providerId: this.capabilities.providerId,
        modelId: this.capabilities.modelId,
        detectedLanguages: parsed.language ? [parsed.language.toLowerCase()] : [],
        segments: parsed.segments.map((seg) => ({
          startMs: Math.max(0, Math.round(seg.start * 1000)),
          endMs: Math.max(0, Math.round(seg.end * 1000)),
          text: seg.text,
          languageCode: parsed.language ?? null,
          confidence: null,
        })),
      };
    } finally {
      await fs.rm(outDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}
