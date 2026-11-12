import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { ALLOWED_AUDIO_EXTENSIONS, ALLOWED_AUDIO_MIME_TYPES } from "@slate/contracts";
import { AppError } from "./errors.js";

const execFileAsync = promisify(execFile);

const ALLOWED_EXT_SET = new Set<string>(ALLOWED_AUDIO_EXTENSIONS);
const ALLOWED_MIME_SET = new Set<string>(ALLOWED_AUDIO_MIME_TYPES);

export type AudioMagicFormat = "wav" | "mp3" | "mp4_m4a" | "aac" | "webm" | "ogg";

export interface AudioInspectionResult {
  format: AudioMagicFormat;
  codecName: string;
  durationMs: number;
  sampleRateHz: number | null;
  channels: number | null;
}

export interface AudioInspector {
  inspectFile(params: {
    filePath: string;
    declaredMime: string;
    maxDurationSeconds: number;
  }): Promise<AudioInspectionResult>;
}

export function normalizeMimeType(rawMime: string): string {
  return (rawMime.split(";")[0] ?? "").trim().toLowerCase();
}

export function extractSafeAudioExtension(filename: string): string {
  const baseName = path.basename(filename.trim());
  const ext = path.extname(baseName).toLowerCase();
  if (!ALLOWED_EXT_SET.has(ext)) {
    throw new AppError({
      statusCode: 415,
      code: "UNSUPPORTED_MEDIA_TYPE",
      message:
        "Unsupported audio file extension. Allowed formats: WAV, MP3, M4A, AAC, WebM, OGG/Opus.",
    });
  }
  return ext;
}

export function assertAllowedAudioMime(rawMime: string): string {
  const normalized = normalizeMimeType(rawMime);
  if (!ALLOWED_MIME_SET.has(normalized)) {
    throw new AppError({
      statusCode: 415,
      code: "UNSUPPORTED_MEDIA_TYPE",
      message: "Unsupported audio MIME type. Slate accepts audio-only uploads.",
    });
  }
  return normalized;
}

export function inspectAudioMagicBytes(header: Buffer): AudioMagicFormat | null {
  if (header.byteLength < 12) {
    return null;
  }

  // RIFF....WAVE
  if (
    header.subarray(0, 4).toString("ascii") === "RIFF" &&
    header.subarray(8, 12).toString("ascii") === "WAVE"
  ) {
    return "wav";
  }

  // OggS
  if (header.subarray(0, 4).toString("ascii") === "OggS") {
    return "ogg";
  }

  // EBML (WebM / Matroska)
  if (header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3) {
    return "webm";
  }

  // ISO BMFF / M4A (....ftyp)
  if (header.subarray(4, 8).toString("ascii") === "ftyp") {
    return "mp4_m4a";
  }

  // ID3 tag (MP3)
  if (header.subarray(0, 3).toString("ascii") === "ID3") {
    return "mp3";
  }

  // ADTS AAC or raw MPEG frame sync
  if (header[0] === 0xff && ((header[1] ?? 0) & 0xe0) === 0xe0) {
    const layer = ((header[1] ?? 0) >> 1) & 0x03;
    return layer === 0 ? "aac" : "mp3";
  }

  return null;
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  sample_rate?: string;
  channels?: number;
  duration?: string;
  disposition?: {
    attached_pic?: number;
  };
}

interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: {
    duration?: string;
    format_name?: string;
  };
}

export class FfprobeAudioInspector implements AudioInspector {
  constructor(private readonly ffprobePath: string) {}

  async inspectFile(params: {
    filePath: string;
    declaredMime: string;
    maxDurationSeconds: number;
  }): Promise<AudioInspectionResult> {
    const handle = await fs.open(params.filePath, "r");
    let header: Buffer;
    try {
      const buf = Buffer.alloc(64);
      const { bytesRead } = await handle.read(buf, 0, 64, 0);
      header = buf.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }

    const magicFormat = inspectAudioMagicBytes(header);
    if (!magicFormat) {
      throw new AppError({
        statusCode: 415,
        code: "UNSUPPORTED_MEDIA_TYPE",
        message: "Uploaded file header does not match a supported audio container.",
      });
    }

    let stdout: string;
    try {
      const result = await execFileAsync(
        this.ffprobePath,
        ["-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", params.filePath],
        { timeout: 15_000, maxBuffer: 1024 * 1024 },
      );
      stdout = result.stdout;
    } catch (error) {
      throw new AppError({
        statusCode: 415,
        code: "UNSUPPORTED_MEDIA_TYPE",
        message: "Uploaded file could not be decoded as valid audio.",
        cause: error,
      });
    }

    let parsed: FfprobeOutput;
    try {
      parsed = JSON.parse(stdout) as FfprobeOutput;
    } catch (error) {
      throw new AppError({
        statusCode: 415,
        code: "UNSUPPORTED_MEDIA_TYPE",
        message: "Uploaded file metadata inspection failed.",
        cause: error,
      });
    }

    const streams = parsed.streams ?? [];
    const hasVideoTrack = streams.some(
      (stream) => stream.codec_type === "video" && stream.disposition?.attached_pic !== 1,
    );
    if (hasVideoTrack) {
      throw new AppError({
        statusCode: 415,
        code: "UNSUPPORTED_MEDIA_TYPE",
        message: "Video streams are not permitted. Slate accepts audio-only lecture uploads.",
      });
    }

    const audioStream = streams.find((stream) => stream.codec_type === "audio");
    if (!audioStream) {
      throw new AppError({
        statusCode: 415,
        code: "UNSUPPORTED_MEDIA_TYPE",
        message: "No audio stream was found in the uploaded file.",
      });
    }

    const rawDuration = audioStream.duration ?? parsed.format?.duration;
    const durationSec = rawDuration ? Number.parseFloat(rawDuration) : Number.NaN;
    if (!Number.isFinite(durationSec) || durationSec <= 0) {
      throw new AppError({
        statusCode: 422,
        code: "UNPROCESSABLE_ENTITY",
        message: "Could not determine valid audio duration from the uploaded file.",
      });
    }

    const durationMs = Math.round(durationSec * 1000);
    if (durationMs > params.maxDurationSeconds * 1000) {
      throw new AppError({
        statusCode: 422,
        code: "UNPROCESSABLE_ENTITY",
        message: `Audio duration exceeds the institutional limit of ${params.maxDurationSeconds} seconds.`,
      });
    }

    const parsedSampleRate = audioStream.sample_rate
      ? Number.parseInt(audioStream.sample_rate, 10)
      : Number.NaN;

    return {
      format: magicFormat,
      codecName: audioStream.codec_name ?? "unknown",
      durationMs,
      sampleRateHz: Number.isFinite(parsedSampleRate) ? parsedSampleRate : null,
      channels: typeof audioStream.channels === "number" ? audioStream.channels : null,
    };
  }
}
