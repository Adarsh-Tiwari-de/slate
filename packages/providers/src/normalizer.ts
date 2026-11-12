import type {
  AudioLanguageHint,
  TranscriptLanguageMode,
  TranscriptSpeakerKind,
} from "@slate/contracts";
import type {
  CanonicalSegmentRecord,
  CanonicalSpeakerRecord,
  CanonicalTranscriptResult,
  ChunkTranscriptionResult,
  DiarizationResult,
  DiarizationTurn,
  PreprocessedAudioChunk,
} from "./types.js";

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const LATIN_WORD_RE = /[A-Za-z]{2,}/;

function normalizeTextForComparison(input: string): string {
  return input
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenOverlapRatio(a: string, b: string): number {
  const tokensA = new Set(normalizeTextForComparison(a).split(" ").filter(Boolean));
  const tokensB = new Set(normalizeTextForComparison(b).split(" ").filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) {
    return 0;
  }
  let shared = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) {
      shared += 1;
    }
  }
  return shared / Math.min(tokensA.size, tokensB.size);
}

export function inferSegmentLanguageCode(text: string, hint?: string | null): string | null {
  const hasDevanagari = DEVANAGARI_RE.test(text);
  const hasLatin = LATIN_WORD_RE.test(text);

  if (hasDevanagari && hasLatin) {
    return "hi-en";
  }
  if (hasDevanagari) {
    return "hi";
  }
  if (hint && hint.trim() !== "") {
    return hint.trim().toLowerCase();
  }
  if (hasLatin) {
    return "en";
  }
  return null;
}

export function classifyLanguageMode(
  segments: ReadonlyArray<{ text: string; languageCode: string | null }>,
  languageHint: AudioLanguageHint,
): { languageMode: TranscriptLanguageMode; languagesDetected: string[] } {
  let hasHindi = false;
  let hasEnglish = false;

  for (const seg of segments) {
    if (DEVANAGARI_RE.test(seg.text) || seg.languageCode === "hi" || seg.languageCode === "hi-en") {
      hasHindi = true;
    }
    if (LATIN_WORD_RE.test(seg.text) || seg.languageCode === "en" || seg.languageCode === "hi-en") {
      hasEnglish = true;
    }
  }

  const detected: string[] = [];
  if (hasHindi) detected.push("hi");
  if (hasEnglish) detected.push("en");

  if (hasHindi && hasEnglish) {
    return { languageMode: "HINGLISH", languagesDetected: detected };
  }
  if (hasHindi) {
    return {
      languageMode: languageHint === "HINGLISH" ? "HINGLISH" : "HINDI",
      languagesDetected: detected,
    };
  }
  if (hasEnglish) {
    return {
      languageMode: languageHint === "HINGLISH" ? "HINGLISH" : "ENGLISH",
      languagesDetected: detected,
    };
  }
  return { languageMode: "UNKNOWN", languagesDetected: [] };
}

function findBestDiarizationSpeaker(
  startMs: number,
  endMs: number,
  turns: readonly DiarizationTurn[],
): string | null {
  if (turns.length === 0) {
    return null;
  }

  const totals = new Map<string, number>();
  for (const turn of turns) {
    const overlap = Math.min(endMs, turn.endMs) - Math.max(startMs, turn.startMs);
    if (overlap > 0) {
      totals.set(turn.speakerLabel, (totals.get(turn.speakerLabel) ?? 0) + overlap);
    }
  }

  let bestSpeaker: string | null = null;
  let bestDuration = 0;
  for (const [label, dur] of totals.entries()) {
    if (dur > bestDuration) {
      bestDuration = dur;
      bestSpeaker = label;
    }
  }
  return bestSpeaker;
}

export interface MergeTranscriptInput {
  languageHint: AudioLanguageHint;
  chunks: readonly PreprocessedAudioChunk[];
  chunkResults: readonly ChunkTranscriptionResult[];
  diarization: DiarizationResult;
  teacherDisplayName?: string;
  preprocessingProvenance?: Record<string, unknown>;
}

export function mergeChunkTranscriptsAndDiarization(
  input: MergeTranscriptInput,
): CanonicalTranscriptResult {
  const globalSegments: Array<{
    startMs: number;
    endMs: number;
    text: string;
    languageCode: string | null;
    confidence: number | null;
    providerSpeakerLabel: string | null;
    overlapGroup: string | null;
  }> = [];

  for (let i = 0; i < input.chunkResults.length; i += 1) {
    const result = input.chunkResults[i]!;
    const chunk = input.chunks[i];
    const offsetMs = chunk?.startMs ?? 0;
    const overlapThresholdMs = offsetMs + (chunk?.overlapLeadingMs ?? 0) + 1500;

    for (const seg of result.segments) {
      const normalizedText = seg.text.normalize("NFC").replace(/\s+/g, " ").trim();
      if (!normalizedText) {
        continue;
      }

      const startMs = Math.max(0, Math.round(offsetMs + seg.startMs));
      const endMs = Math.max(startMs, Math.round(offsetMs + seg.endMs));

      // Conservative deduplication strictly within overlap window
      if (i > 0 && startMs <= overlapThresholdMs && globalSegments.length > 0) {
        const trailing = globalSegments.slice(-4);
        const duplicate = trailing.some((prev) => {
          const timeOverlap = Math.min(prev.endMs, endMs) - Math.max(prev.startMs, startMs);
          if (timeOverlap < -800) {
            return false;
          }
          return tokenOverlapRatio(prev.text, normalizedText) >= 0.85;
        });
        if (duplicate) {
          continue;
        }
      }

      const diarizedLabel = input.diarization.supported
        ? findBestDiarizationSpeaker(startMs, endMs, input.diarization.turns)
        : null;

      globalSegments.push({
        startMs,
        endMs,
        text: normalizedText,
        languageCode: inferSegmentLanguageCode(normalizedText, seg.languageCode),
        confidence:
          seg.confidence !== undefined && seg.confidence !== null
            ? Math.max(0, Math.min(1, Number(seg.confidence.toFixed(4))))
            : null,
        providerSpeakerLabel: diarizedLabel ?? seg.speakerLabel ?? null,
        overlapGroup: null,
      });
    }
  }

  // Stable chronological order while preserving concurrent overlap turns
  globalSegments.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  // Detect overlapping turns and annotate overlapGroup cleanly
  for (let i = 1; i < globalSegments.length; i += 1) {
    const prev = globalSegments[i - 1]!;
    const curr = globalSegments[i]!;
    if (curr.startMs < prev.endMs) {
      const groupId = prev.overlapGroup ?? `overlap-${i}`;
      prev.overlapGroup = groupId;
      curr.overlapGroup = groupId;
    }
  }

  // Build speakers ONLY from observed labels (never fabricate labels when diarization unsupported)
  const durationByLabel = new Map<string, number>();
  for (const seg of globalSegments) {
    if (seg.providerSpeakerLabel) {
      const dur = Math.max(200, seg.endMs - seg.startMs);
      durationByLabel.set(
        seg.providerSpeakerLabel,
        (durationByLabel.get(seg.providerSpeakerLabel) ?? 0) + dur,
      );
    }
  }

  const sortedLabels = [...durationByLabel.entries()].sort((a, b) => b[1] - a[1]);
  const speakers: CanonicalSpeakerRecord[] = [];
  let studentCounter = 1;

  for (let idx = 0; idx < sortedLabels.length; idx += 1) {
    const [providerLabel] = sortedLabels[idx]!;
    const isTeacher = idx === 0 && input.diarization.supported;
    let speakerKind: TranscriptSpeakerKind = "UNKNOWN";
    let displayLabel = `Speaker ${idx + 1}`;

    if (isTeacher) {
      speakerKind = "TEACHER";
      displayLabel = input.teacherDisplayName ? `Teacher (${input.teacherDisplayName})` : "Teacher";
    } else if (input.diarization.supported) {
      speakerKind = "STUDENT";
      displayLabel = `Student ${studentCounter}`;
      studentCounter += 1;
    }

    speakers.push({
      providerLabel,
      displayLabel,
      speakerKind,
      isPrimaryTeacher: isTeacher,
      referenceMatchMethod: isTeacher ? "dominant_speaking_duration" : null,
    });
  }

  const segments: CanonicalSegmentRecord[] = globalSegments.map((seg, index) => ({
    sequenceNumber: index,
    startMs: seg.startMs,
    endMs: seg.endMs,
    text: seg.text,
    languageCode: seg.languageCode,
    speakerProviderLabel: seg.providerSpeakerLabel,
    confidence: seg.confidence,
    overlapGroup: seg.overlapGroup,
  }));

  const { languageMode, languagesDetected } = classifyLanguageMode(segments, input.languageHint);
  const firstResult = input.chunkResults[0];

  return {
    schemaVersion: 1,
    languageMode,
    languagesDetected,
    providerId: firstResult?.providerId ?? "unknown",
    modelId: firstResult?.modelId ?? "unknown",
    speakers,
    segments,
    provenance: {
      preprocessing: input.preprocessingProvenance ?? {},
      chunkCount: input.chunks.length,
      chunks: input.chunks.map((c) => ({
        index: c.index,
        startMs: c.startMs,
        endMs: c.endMs,
        overlapLeadingMs: c.overlapLeadingMs,
      })),
      diarization: {
        providerId: input.diarization.providerId,
        modelId: input.diarization.modelId,
        supported: input.diarization.supported,
        speakerCount: speakers.length,
      },
    },
  };
}
