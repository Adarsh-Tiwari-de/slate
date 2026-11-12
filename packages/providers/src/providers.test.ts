import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  MockDiarizationProvider,
  MockTranscriptionProvider,
  NoopDiarizationProvider,
  OpenAiTranscriptionProvider,
  ProviderConfigurationError,
  ProviderRegistry,
  ProviderTransientError,
  mergeChunkTranscriptsAndDiarization,
  parseFfmpegSilenceDetect,
  planAudioChunks,
} from "./index.js";

describe("@slate/providers", () => {
  const tempFiles: string[] = [];

  afterAll(async () => {
    for (const file of tempFiles) {
      await fs.rm(file, { force: true }).catch(() => {});
    }
  });

  it("rejects deprecated gpt-4o-transcribe-diarize in registry and OpenAI adapter", () => {
    const registry = new ProviderRegistry();
    expect(() =>
      registry.register({
        providerId: "openai",
        displayName: "Bad",
        providerKind: "STT",
        modelId: "gpt-4o-transcribe-diarize",
        supportedLanguages: ["en"],
        supportsDiarization: true,
        supportsWordTimestamps: true,
        supportsOverlap: false,
        maxChunkDurationSeconds: 1200,
        maxFileBytes: 1000,
      }),
    ).toThrow(ProviderConfigurationError);

    expect(
      () =>
        new OpenAiTranscriptionProvider({
          apiKey: "sk-test",
          baseUrl: "https://api.openai.com/v1",
          model: "gpt-4o-transcribe-diarize",
        }),
    ).toThrow(ProviderConfigurationError);
  });

  it("plans chunks around ffmpeg silence boundaries with controlled overlap", () => {
    const stderr = `
      [silencedetect @ 0x1] silence_start: 19.8
      [silencedetect @ 0x1] silence_end: 20.6 | silence_duration: 0.8
      [silencedetect @ 0x1] silence_start: 39.2
      [silencedetect @ 0x1] silence_end: 40.0 | silence_duration: 0.8
    `;
    const silences = parseFfmpegSilenceDetect(stderr, 45_000);
    expect(silences).toHaveLength(2);

    const chunks = planAudioChunks(45_000, 20_000, 2_000, silences);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0]!.startMs).toBe(0);
    // Split occurs cleanly at first silence midpoint (~20200ms)
    expect(chunks[0]!.endMs).toBe(20_200);
    expect(chunks[1]!.startMs).toBe(18_200);
    expect(chunks[1]!.overlapLeadingMs).toBe(2_000);
  });

  it("reconciles multi-chunk timestamps, Hinglish script detection, overlap deduplication, and degrades cleanly without diarization", async () => {
    const mockStt = new MockTranscriptionProvider();
    const noopDiarize = new NoopDiarizationProvider();
    const mockDiarize = new MockDiarizationProvider();

    const chunks = [
      {
        index: 0,
        filePath: "chunk-0.wav",
        startMs: 0,
        endMs: 10_000,
        overlapLeadingMs: 0,
        durationMs: 10_000,
      },
      {
        index: 1,
        filePath: "chunk-1.wav",
        startMs: 8_000,
        endMs: 18_000,
        overlapLeadingMs: 2_000,
        durationMs: 10_000,
      },
    ];

    const diarized = mergeChunkTranscriptsAndDiarization({
      languageHint: "HINGLISH",
      chunks,
      chunkResults: [
        {
          providerId: "mock-stt",
          modelId: "v1",
          detectedLanguages: ["hi", "en"],
          segments: [
            {
              startMs: 0,
              endMs: 4000,
              text: "Aaj hum DBMS B-Tree padhenge.",
              languageCode: "hi-en",
              confidence: 0.92,
            },
            {
              startMs: 7500,
              endMs: 9500,
              text: "Sir, leaf node mein pointer hota hai?",
              languageCode: "hi-en",
              confidence: 0.89,
            },
          ],
        },
        {
          providerId: "mock-stt",
          modelId: "v1",
          detectedLanguages: ["hi", "en"],
          segments: [
            // Overlap duplicate near start of chunk 1 -> conservatively deduplicated
            {
              startMs: 100,
              endMs: 1500,
              text: "Sir, leaf node mein pointer hota hai?",
              languageCode: "hi-en",
              confidence: 0.9,
            },
            // Genuine continuation -> kept with +8000ms offset!
            {
              startMs: 2000,
              endMs: 6000,
              text: "हाँ, B+ Tree में सभी रिकॉर्ड्स लीफ नोड्स पर होते हैं।",
              languageCode: "hi",
              confidence: 0.95,
            },
          ],
        },
      ],
      diarization: {
        providerId: "mock-diarization",
        modelId: "v1",
        supported: true,
        turns: [
          { speakerLabel: "SPEAKER_00", startMs: 0, endMs: 7000 },
          { speakerLabel: "SPEAKER_01", startMs: 7000, endMs: 9800 },
          { speakerLabel: "SPEAKER_00", startMs: 9800, endMs: 15000 },
        ],
      },
      teacherDisplayName: "Prof. Verma",
    });

    expect(diarized.languageMode).toBe("HINGLISH");
    expect(diarized.languagesDetected).toEqual(["hi", "en"]);
    expect(diarized.segments).toHaveLength(3);
    expect(diarized.segments[2]!.startMs).toBe(10_000);
    expect(diarized.segments[2]!.text).toContain("B+ Tree");
    expect(diarized.segments[2]!.text).toContain("लीफ नोड्स");
    expect(diarized.speakers.find((s) => s.isPrimaryTeacher)?.displayLabel).toBe(
      "Teacher (Prof. Verma)",
    );
    expect(diarized.speakers.some((s) => s.speakerKind === "STUDENT")).toBe(true);

    // Unsupported diarization must NOT fabricate Teacher/Student labels
    const resHi = await mockStt.transcribeChunk({
      chunkFilePath: "c.wav",
      chunkIndex: 0,
      chunkStartMs: 0,
      chunkDurationMs: 5000,
      languageHint: "HI",
    });
    const noDiaResult = await noopDiarize.diarize({
      audioFilePath: "c.wav",
      durationMs: 5000,
      languageHint: "HI",
    });
    const unknownMerged = mergeChunkTranscriptsAndDiarization({
      languageHint: "HI",
      chunks: [
        {
          index: 0,
          filePath: "c.wav",
          startMs: 0,
          endMs: 5000,
          overlapLeadingMs: 0,
          durationMs: 5000,
        },
      ],
      chunkResults: [resHi],
      diarization: noDiaResult,
    });
    expect(unknownMerged.languageMode).toBe("HINDI");
    expect(unknownMerged.speakers).toHaveLength(0);
    expect(unknownMerged.segments.every((s) => s.speakerProviderLabel === null)).toBe(true);

    // Mock diarization sanity for EN
    const resEn = await mockStt.transcribeChunk({
      chunkFilePath: "c.wav",
      chunkIndex: 0,
      chunkStartMs: 0,
      chunkDurationMs: 6000,
      languageHint: "EN",
    });
    const diaEn = await mockDiarize.diarize({
      audioFilePath: "c.wav",
      durationMs: 6000,
      languageHint: "EN",
    });
    const mergedEn = mergeChunkTranscriptsAndDiarization({
      languageHint: "EN",
      chunks: [
        {
          index: 0,
          filePath: "c.wav",
          startMs: 0,
          endMs: 6000,
          overlapLeadingMs: 0,
          durationMs: 6000,
        },
      ],
      chunkResults: [resEn],
      diarization: diaEn,
    });
    expect(mergedEn.languageMode).toBe("ENGLISH");
    expect(mergedEn.segments).toHaveLength(3);
  });

  it("calls OpenAI STT HTTP adapter cleanly and classifies 429/5xx as retryable ProviderTransientError", async () => {
    const tmpFile = path.join(os.tmpdir(), `slate-stt-test-${Date.now()}.wav`);
    tempFiles.push(tmpFile);
    await fs.writeFile(tmpFile, Buffer.from("RIFF\x00\x00\x00\x00WAVE"));

    const fetchOk = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            text: "Hello class.",
            language: "en",
            segments: [{ start: 0.25, end: 1.75, text: "Hello class.", avg_logprob: -0.1 }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );

    const provider = new OpenAiTranscriptionProvider({
      apiKey: "sk-unit-test-key",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-transcribe",
      fetchImpl: fetchOk as unknown as typeof fetch,
    });

    const out = await provider.transcribeChunk({
      chunkFilePath: tmpFile,
      chunkIndex: 0,
      chunkStartMs: 0,
      chunkDurationMs: 2000,
      languageHint: "HINGLISH",
    });
    expect(fetchOk).toHaveBeenCalledTimes(1);
    expect(out.segments[0]!.startMs).toBe(250);
    expect(out.segments[0]!.endMs).toBe(1750);

    const rateLimited = new OpenAiTranscriptionProvider({
      apiKey: "sk-unit-test-key",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-transcribe",
      fetchImpl: vi.fn(
        async () => new Response("rate limit", { status: 429 }),
      ) as unknown as typeof fetch,
    });
    await expect(
      rateLimited.transcribeChunk({
        chunkFilePath: tmpFile,
        chunkIndex: 0,
        chunkStartMs: 0,
        chunkDurationMs: 2000,
        languageHint: "EN",
      }),
    ).rejects.toBeInstanceOf(ProviderTransientError);
  });
});
