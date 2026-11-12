import type {
  AudioLanguageHint,
  TranscriptLanguageMode,
  TranscriptSpeakerKind,
} from "@slate/contracts";

export type ProviderKind = "STT" | "DIARIZATION" | "AUDIO_PREPROCESSING" | "LLM";

export interface ProviderCapabilities {
  providerId: string;
  displayName: string;
  providerKind: ProviderKind;
  modelId: string;
  supportedLanguages: readonly ("hi" | "en" | "hinglish")[];
  supportsDiarization: boolean;
  supportsWordTimestamps: boolean;
  supportsOverlap: boolean;
  maxChunkDurationSeconds: number;
  maxFileBytes: number;
}

export class ProviderConfigurationError extends Error {
  readonly code = "PROVIDER_CONFIGURATION_ERROR";
  constructor(message: string) {
    super(message);
    this.name = "ProviderConfigurationError";
  }
}

export class ProviderTransientError extends Error {
  readonly code = "PROVIDER_TRANSIENT_ERROR";
  constructor(message: string) {
    super(message);
    this.name = "ProviderTransientError";
  }
}

export interface PreprocessedAudioChunk {
  index: number;
  filePath: string;
  startMs: number;
  endMs: number;
  overlapLeadingMs: number;
  durationMs: number;
}

export interface AudioPreprocessingOptions {
  inputFilePath: string;
  workDir: string;
  denoiseEnabled: boolean;
  targetChunkSeconds: number;
  overlapSeconds: number;
}

export interface AudioPreprocessingResult {
  canonicalWavPath: string;
  durationMs: number;
  sampleRate: number;
  channels: number;
  denoiseApplied: boolean;
  silenceIntervalsMs: Array<{ startMs: number; endMs: number }>;
  chunks: PreprocessedAudioChunk[];
  configSnapshot: {
    preprocessorId: string;
    sampleRate: number;
    channels: number;
    denoiseEnabled: boolean;
    filterGraph: string;
    targetChunkSeconds: number;
    overlapSeconds: number;
  };
}

export interface AudioPreprocessor {
  readonly capabilities: ProviderCapabilities;
  preprocess(options: AudioPreprocessingOptions): Promise<AudioPreprocessingResult>;
}

export interface RawTranscriptSegment {
  startMs: number;
  endMs: number;
  text: string;
  languageCode?: string | null;
  confidence?: number | null;
  speakerLabel?: string | null;
}

export interface ChunkTranscriptionRequest {
  chunkFilePath: string;
  chunkIndex: number;
  chunkStartMs: number;
  chunkDurationMs: number;
  languageHint: AudioLanguageHint;
  vocabularyHints?: readonly string[];
  priorContextText?: string;
}

export interface ChunkTranscriptionResult {
  providerId: string;
  modelId: string;
  detectedLanguages: string[];
  segments: RawTranscriptSegment[];
  rawMetadata?: Record<string, unknown>;
}

export interface TranscriptionProvider {
  readonly capabilities: ProviderCapabilities;
  transcribeChunk(request: ChunkTranscriptionRequest): Promise<ChunkTranscriptionResult>;
}

export interface DiarizationTurn {
  speakerLabel: string;
  startMs: number;
  endMs: number;
  confidence?: number | null;
}

export interface DiarizationRequest {
  audioFilePath: string;
  durationMs: number;
  languageHint: AudioLanguageHint;
  teacherDisplayName?: string;
}

export interface DiarizationResult {
  providerId: string;
  modelId: string;
  supported: boolean;
  turns: DiarizationTurn[];
}

export interface DiarizationProvider {
  readonly capabilities: ProviderCapabilities;
  diarize(request: DiarizationRequest): Promise<DiarizationResult>;
}

export interface CanonicalSpeakerRecord {
  providerLabel: string;
  displayLabel: string;
  speakerKind: TranscriptSpeakerKind;
  isPrimaryTeacher: boolean;
  referenceMatchMethod: string | null;
}

export interface CanonicalSegmentRecord {
  sequenceNumber: number;
  startMs: number;
  endMs: number;
  text: string;
  languageCode: string | null;
  speakerProviderLabel: string | null;
  confidence: number | null;
  overlapGroup: string | null;
}

export interface CanonicalTranscriptResult {
  schemaVersion: 1;
  languageMode: TranscriptLanguageMode;
  languagesDetected: string[];
  providerId: string;
  modelId: string;
  speakers: CanonicalSpeakerRecord[];
  segments: CanonicalSegmentRecord[];
  provenance: Record<string, unknown>;
}

export const DEPRECATED_PROVIDER_MODELS = new Set<string>(["gpt-4o-transcribe-diarize"]);

export class ProviderRegistry {
  private readonly capabilitiesByKey = new Map<string, ProviderCapabilities>();

  register(cap: ProviderCapabilities): void {
    if (DEPRECATED_PROVIDER_MODELS.has(cap.modelId)) {
      throw new ProviderConfigurationError(
        `Model "${cap.modelId}" is deprecated and prohibited by Slate architecture.`,
      );
    }
    this.capabilitiesByKey.set(`${cap.providerKind}:${cap.providerId}`, cap);
  }

  get(kind: ProviderKind, providerId: string): ProviderCapabilities | undefined {
    return this.capabilitiesByKey.get(`${kind}:${providerId}`);
  }

  listAll(): ProviderCapabilities[] {
    return [...this.capabilitiesByKey.values()];
  }
}
