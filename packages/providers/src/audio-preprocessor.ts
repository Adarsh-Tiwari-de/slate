import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type {
  AudioPreprocessingOptions,
  AudioPreprocessingResult,
  AudioPreprocessor,
  PreprocessedAudioChunk,
  ProviderCapabilities,
} from "./types.js";

const execFileAsync = promisify(execFile);

export interface PlannedChunk {
  index: number;
  startMs: number;
  endMs: number;
  overlapLeadingMs: number;
}

export function parseFfmpegSilenceDetect(
  stderrText: string,
  totalDurationMs: number,
): Array<{ startMs: number; endMs: number }> {
  const intervals: Array<{ startMs: number; endMs: number }> = [];
  let openStartMs: number | null = null;

  for (const line of stderrText.split(/\r?\n/)) {
    const startMatch = /silence_start:\s*([0-9]+(?:\.[0-9]+)?)/.exec(line);
    if (startMatch) {
      openStartMs = Math.max(0, Math.round(Number.parseFloat(startMatch[1]!) * 1000));
      continue;
    }

    const endMatch = /silence_end:\s*([0-9]+(?:\.[0-9]+)?)/.exec(line);
    if (endMatch && openStartMs !== null) {
      const endMs = Math.min(totalDurationMs, Math.round(Number.parseFloat(endMatch[1]!) * 1000));
      if (endMs >= openStartMs) {
        intervals.push({ startMs: openStartMs, endMs });
      }
      openStartMs = null;
    }
  }

  if (openStartMs !== null && openStartMs <= totalDurationMs) {
    intervals.push({ startMs: openStartMs, endMs: totalDurationMs });
  }

  return intervals;
}

export function planAudioChunks(
  totalDurationMs: number,
  targetChunkMs: number,
  overlapMs: number,
  silenceIntervalsMs: ReadonlyArray<{ startMs: number; endMs: number }>,
): PlannedChunk[] {
  if (totalDurationMs <= 0) {
    return [];
  }
  const safeTarget = Math.max(5_000, targetChunkMs);
  const safeOverlap = Math.max(0, Math.min(overlapMs, Math.floor(safeTarget / 4)));

  if (totalDurationMs <= safeTarget) {
    return [
      {
        index: 0,
        startMs: 0,
        endMs: totalDurationMs,
        overlapLeadingMs: 0,
      },
    ];
  }

  const silenceMidpoints = silenceIntervalsMs.map((s) => Math.round((s.startMs + s.endMs) / 2));
  const chunks: PlannedChunk[] = [];
  let cursor = 0;
  let index = 0;

  while (cursor < totalDurationMs) {
    const idealEnd = Math.min(totalDurationMs, cursor + safeTarget);
    let actualEnd = idealEnd;

    if (idealEnd < totalDurationMs) {
      const searchMin = cursor + Math.round(safeTarget * 0.75);
      const searchMax = Math.min(totalDurationMs - 1000, cursor + Math.round(safeTarget * 1.15));
      let bestMid: number | null = null;
      let bestDistance = Number.POSITIVE_INFINITY;

      for (const mid of silenceMidpoints) {
        if (mid >= searchMin && mid <= searchMax) {
          const dist = Math.abs(mid - idealEnd);
          if (dist < bestDistance) {
            bestDistance = dist;
            bestMid = mid;
          }
        }
      }
      if (bestMid !== null) {
        actualEnd = bestMid;
      }
    }

    const overlapLeadingMs = index === 0 ? 0 : Math.min(safeOverlap, actualEnd - cursor);
    chunks.push({
      index,
      startMs: cursor,
      endMs: actualEnd,
      overlapLeadingMs,
    });

    if (actualEnd >= totalDurationMs) {
      break;
    }

    const nextCursor = Math.max(cursor + 1000, actualEnd - safeOverlap);
    cursor = nextCursor;
    index += 1;
  }

  return chunks;
}

export class FfmpegAudioPreprocessor implements AudioPreprocessor {
  readonly capabilities: ProviderCapabilities = {
    providerId: "ffmpeg-canonical-wav",
    displayName: "FFmpeg 16kHz Mono PCM + Conservative Denoise & VAD",
    providerKind: "AUDIO_PREPROCESSING",
    modelId: "ffmpeg-pcm-s16le",
    supportedLanguages: ["hi", "en", "hinglish"],
    supportsDiarization: false,
    supportsWordTimestamps: false,
    supportsOverlap: true,
    maxChunkDurationSeconds: 7200,
    maxFileBytes: 524_288_000,
  };

  constructor(
    private readonly ffmpegPath: string,
    private readonly ffprobePath: string,
  ) {}

  async preprocess(options: AudioPreprocessingOptions): Promise<AudioPreprocessingResult> {
    await fs.mkdir(options.workDir, { recursive: true });
    const canonicalWavPath = path.join(options.workDir, "canonical-16k-mono.wav");

    // Conservative filter chain avoids noise gates that clip quiet student questions.
    const filterGraph = options.denoiseEnabled
      ? "highpass=f=80,afftdn=nr=8:nf=-35"
      : "highpass=f=60";

    await execFileAsync(this.ffmpegPath, [
      "-y",
      "-i",
      options.inputFilePath,
      "-vn",
      "-af",
      filterGraph,
      "-ac",
      "1",
      "-ar",
      "16000",
      "-c:a",
      "pcm_s16le",
      canonicalWavPath,
    ]);

    const probeOut = await execFileAsync(this.ffprobePath, [
      "-v",
      "quiet",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      canonicalWavPath,
    ]);
    const parsedProbe = JSON.parse(probeOut.stdout) as {
      format?: { duration?: string };
      streams?: Array<{ sample_rate?: string; channels?: number }>;
    };
    const rawDurationSec = Number.parseFloat(parsedProbe.format?.duration ?? "0");
    const durationMs = Math.max(100, Math.round(rawDurationSec * 1000));
    const sampleRate = Number.parseInt(parsedProbe.streams?.[0]?.sample_rate ?? "16000", 10);
    const channels = parsedProbe.streams?.[0]?.channels ?? 1;

    let silenceStderr: string;
    try {
      const res = await execFileAsync(this.ffmpegPath, [
        "-i",
        canonicalWavPath,
        "-af",
        "silencedetect=noise=-35dB:d=0.5",
        "-f",
        "null",
        "-",
      ]);
      silenceStderr = res.stderr;
    } catch (error) {
      silenceStderr =
        typeof error === "object" && error !== null && "stderr" in error
          ? String((error as { stderr: unknown }).stderr)
          : "";
    }

    const silenceIntervalsMs = parseFfmpegSilenceDetect(silenceStderr, durationMs);
    const planned = planAudioChunks(
      durationMs,
      options.targetChunkSeconds * 1000,
      options.overlapSeconds * 1000,
      silenceIntervalsMs,
    );

    const chunks: PreprocessedAudioChunk[] = [];
    if (planned.length <= 1) {
      chunks.push({
        index: 0,
        filePath: canonicalWavPath,
        startMs: 0,
        endMs: durationMs,
        overlapLeadingMs: 0,
        durationMs,
      });
    } else {
      for (const item of planned) {
        const chunkPath = path.join(
          options.workDir,
          `chunk-${String(item.index).padStart(4, "0")}.wav`,
        );
        const chunkDurMs = Math.max(100, item.endMs - item.startMs);
        await execFileAsync(this.ffmpegPath, [
          "-y",
          "-ss",
          (item.startMs / 1000).toFixed(3),
          "-t",
          (chunkDurMs / 1000).toFixed(3),
          "-i",
          canonicalWavPath,
          "-c",
          "copy",
          chunkPath,
        ]);
        chunks.push({
          index: item.index,
          filePath: chunkPath,
          startMs: item.startMs,
          endMs: item.endMs,
          overlapLeadingMs: item.overlapLeadingMs,
          durationMs: chunkDurMs,
        });
      }
    }

    return {
      canonicalWavPath,
      durationMs,
      sampleRate,
      channels,
      denoiseApplied: options.denoiseEnabled,
      silenceIntervalsMs,
      chunks,
      configSnapshot: {
        preprocessorId: this.capabilities.providerId,
        sampleRate,
        channels,
        denoiseEnabled: options.denoiseEnabled,
        filterGraph,
        targetChunkSeconds: options.targetChunkSeconds,
        overlapSeconds: options.overlapSeconds,
      },
    };
  }
}
