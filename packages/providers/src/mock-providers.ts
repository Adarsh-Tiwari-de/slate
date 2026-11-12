import type {
  ChunkTranscriptionRequest,
  ChunkTranscriptionResult,
  DiarizationProvider,
  DiarizationRequest,
  DiarizationResult,
  ProviderCapabilities,
  TranscriptionProvider,
} from "./types.js";

function buildScaledMockUtterances(
  hint: ChunkTranscriptionRequest["languageHint"],
  chunkStartMs: number,
  chunkDurationMs: number,
): Array<{
  relStartMs: number;
  relEndMs: number;
  text: string;
  languageCode: string;
  confidence: number;
}> {
  const safeDur = Math.max(1200, chunkDurationMs);
  const seg1End = Math.round(safeDur * 0.35);
  const seg2Start = seg1End;
  const seg2End = Math.round(safeDur * 0.65);
  const seg3Start = seg2End;
  const seg3End = safeDur;

  if (hint === "HI") {
    return [
      {
        relStartMs: 0,
        relEndMs: seg1End,
        text: "आज की कक्षा में हम डेटाबेस नॉर्मलाइज़ेशन और कीज़ का अभ्यास करेंगे।",
        languageCode: "hi",
        confidence: 0.94,
      },
      {
        relStartMs: seg2Start,
        relEndMs: seg2End,
        text: "सर, क्या प्राइमरी की हमेशा नल-मुक्त होनी चाहिए?",
        languageCode: "hi",
        confidence: 0.89,
      },
      {
        relStartMs: seg3Start,
        relEndMs: seg3End,
        text: "हाँ बिल्कुल, हर टपल की विशिष्ट पहचान के लिए प्राइमरी की नॉट-नल और यूनिक होती है।",
        languageCode: "hi",
        confidence: 0.95,
      },
    ];
  }

  if (hint === "EN") {
    return [
      {
        relStartMs: 0,
        relEndMs: seg1End,
        text: "Today we examine dynamic programming memoization and state transitions.",
        languageCode: "en",
        confidence: 0.95,
      },
      {
        relStartMs: seg2Start,
        relEndMs: seg2End,
        text: "Excuse me, how do we choose base cases when overlapping subproblems occur?",
        languageCode: "en",
        confidence: 0.9,
      },
      {
        relStartMs: seg3Start,
        relEndMs: seg3End,
        text: "Good question: anchor the smallest subproblem with zero dependencies first before recursing.",
        languageCode: "en",
        confidence: 0.96,
      },
    ];
  }

  // HINGLISH or AUTO default classroom mix preserving student question & teacher explanation
  return [
    {
      relStartMs: 0,
      relEndMs: seg1End,
      text: `Aaj ke lecture me hum B-Tree index ka structure aur time complexity (chunk ${Math.floor(chunkStartMs / 1000)}s) samjhenge.`,
      languageCode: "hi-en",
      confidence: 0.93,
    },
    {
      relStartMs: seg2Start,
      relEndMs: seg2End,
      text: "Sir, B-Tree aur B+ Tree ke leaf pointers mein main difference kya hota hai?",
      languageCode: "hi-en",
      confidence: 0.88,
    },
    {
      relStartMs: seg3Start,
      relEndMs: seg3End,
      text: "Bahut accha sawaal — B+ Tree mein saara data record leaf nodes par linked list ke form mein hota hai, jisse range queries O(log n + k) mein fast ho jaati hain.",
      languageCode: "hi-en",
      confidence: 0.94,
    },
  ];
}

export class MockTranscriptionProvider implements TranscriptionProvider {
  readonly capabilities: ProviderCapabilities = {
    providerId: "mock-stt",
    displayName: "Deterministic Test/Dev STT Adapter",
    providerKind: "STT",
    modelId: "slate-mock-stt-v1",
    supportedLanguages: ["hi", "en", "hinglish"],
    supportsDiarization: false,
    supportsWordTimestamps: true,
    supportsOverlap: false,
    maxChunkDurationSeconds: 7200,
    maxFileBytes: 524_288_000,
  };

  async transcribeChunk(request: ChunkTranscriptionRequest): Promise<ChunkTranscriptionResult> {
    const items = buildScaledMockUtterances(
      request.languageHint,
      request.chunkStartMs,
      request.chunkDurationMs,
    );
    const langs = [...new Set(items.map((item) => item.languageCode))];
    return {
      providerId: this.capabilities.providerId,
      modelId: this.capabilities.modelId,
      detectedLanguages: langs,
      segments: items.map((item) => ({
        startMs: item.relStartMs,
        endMs: item.relEndMs,
        text: item.text,
        languageCode: item.languageCode,
        confidence: item.confidence,
      })),
    };
  }
}

export class MockDiarizationProvider implements DiarizationProvider {
  readonly capabilities: ProviderCapabilities = {
    providerId: "mock-diarization",
    displayName: "Deterministic Test/Dev Diarization Adapter",
    providerKind: "DIARIZATION",
    modelId: "slate-mock-diarize-v1",
    supportedLanguages: ["hi", "en", "hinglish"],
    supportsDiarization: true,
    supportsWordTimestamps: false,
    supportsOverlap: true,
    maxChunkDurationSeconds: 7200,
    maxFileBytes: 524_288_000,
  };

  async diarize(request: DiarizationRequest): Promise<DiarizationResult> {
    const dur = Math.max(1200, request.durationMs);
    const t1End = Math.round(dur * 0.35);
    const s1End = Math.round(dur * 0.65);

    return {
      providerId: this.capabilities.providerId,
      modelId: this.capabilities.modelId,
      supported: true,
      turns: [
        { speakerLabel: "SPEAKER_00", startMs: 0, endMs: t1End, confidence: 0.96 },
        { speakerLabel: "SPEAKER_01", startMs: t1End, endMs: s1End, confidence: 0.9 },
        { speakerLabel: "SPEAKER_00", startMs: s1End, endMs: dur, confidence: 0.95 },
      ],
    };
  }
}
