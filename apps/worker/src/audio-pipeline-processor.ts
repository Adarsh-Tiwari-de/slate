import fs from "node:fs/promises";
import { createReadStream } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AppConfig } from "@slate/config";
import type {
  AudioLanguageHint,
  NotesGenerationLanguageMode,
  TranscriptLanguageMode,
  TranscriptSpeakerKind,
} from "@slate/contracts";
import type { Prisma, PrismaClient } from "@slate/database";
import {
  generateValidatedNotes,
  mergeChunkTranscriptsAndDiarization,
  NotesSchemaValidationError,
  ProviderConfigurationError,
  type AudioPreprocessor,
  type ChunkTranscriptionResult,
  type DiarizationProvider,
  type NotesGenerationProvider,
  type TranscriptionProvider,
} from "@slate/providers";
import type { StorageAdapter } from "@slate/storage";
import type { Logger } from "pino";
import {
  ProcessingStageError,
  type LecturePipelineProcessor,
  type PipelineRunContext,
} from "./pipeline.js";

export interface RealAudioPipelineProcessorDeps {
  prisma: PrismaClient;
  storage: StorageAdapter;
  config: AppConfig;
  preprocessor: AudioPreprocessor;
  sttProvider: TranscriptionProvider;
  diarizationProvider: DiarizationProvider;
  notesProvider?: NotesGenerationProvider;
  logger: Logger;
  stageHookAfterTranscript?: (input: {
    lectureId: string;
    transcriptVersionId: string;
    runId: string;
  }) => Promise<void>;
}

interface StoredNotesRunOptions {
  transcriptVersionId?: string;
  targetLanguageMode?: NotesGenerationLanguageMode;
  confirmOverwriteEdited?: boolean;
}

export class RealAudioPipelineProcessor implements LecturePipelineProcessor {
  constructor(private readonly deps: RealAudioPipelineProcessorDeps) {}

  private extractNotesRunOptions(snapshot: unknown): StoredNotesRunOptions {
    if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
      return {};
    }
    const raw = (snapshot as { notesRequest?: unknown }).notesRequest;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return {};
    }
    const obj = raw as Record<string, unknown>;
    return {
      transcriptVersionId:
        typeof obj.transcriptVersionId === "string" ? obj.transcriptVersionId : undefined,
      targetLanguageMode:
        obj.targetLanguageMode === "ENGLISH" || obj.targetLanguageMode === "SOURCE"
          ? obj.targetLanguageMode
          : undefined,
      confirmOverwriteEdited: obj.confirmOverwriteEdited === true,
    };
  }

  private async generateAndPersistNotes(
    ctx: PipelineRunContext,
    params: {
      lectureId: string;
      lectureTitle: string;
      subjectTitle: string;
      transcriptVersionId: string;
      options: StoredNotesRunOptions;
    },
  ): Promise<void> {
    if (!this.deps.notesProvider) {
      return;
    }

    const transcript = await this.deps.prisma.transcriptVersion.findFirst({
      where: { id: params.transcriptVersionId, lectureId: params.lectureId },
      include: {
        speakers: true,
        segments: { orderBy: { sequenceNumber: "asc" } },
      },
    });
    if (!transcript) {
      throw new ProcessingStageError(
        "MISSING_TRANSCRIPT",
        "Target transcript version was not found for notes generation.",
      );
    }

    const speakersById = new Map(transcript.speakers.map((sp) => [sp.id, sp]));
    const targetLanguageMode = params.options.targetLanguageMode ?? "SOURCE";

    const generated = await generateValidatedNotes(this.deps.notesProvider, {
      lectureTitle: params.lectureTitle,
      subjectTitle: params.subjectTitle,
      languageMode: transcript.languageMode as TranscriptLanguageMode,
      targetLanguageMode,
      segments: transcript.segments.map((seg) => {
        const speaker = seg.speakerId ? speakersById.get(seg.speakerId) : undefined;
        return {
          id: seg.id,
          startMs: seg.startMs,
          endMs: seg.endMs,
          speakerLabel: speaker?.displayLabel ?? "Speaker",
          speakerKind: (speaker?.speakerKind ?? "UNKNOWN") as TranscriptSpeakerKind,
          languageCode: seg.languageCode,
          text: seg.text,
        };
      }),
    });

    await ctx.throwIfCancelled();

    const notesLanguageMode: TranscriptLanguageMode =
      targetLanguageMode === "ENGLISH"
        ? "ENGLISH"
        : (transcript.languageMode as TranscriptLanguageMode);

    await this.deps.prisma.$transaction(async (tx) => {
      const existingCurrent = await tx.notesVersion.findFirst({
        where: { lectureId: params.lectureId, status: "CURRENT" },
        select: { id: true, source: true },
      });

      const latest = await tx.notesVersion.findFirst({
        where: { lectureId: params.lectureId },
        orderBy: { versionNumber: "desc" },
        select: { versionNumber: true },
      });
      const nextVersionNumber = (latest?.versionNumber ?? 0) + 1;

      // Never silently overwrite teacher-edited notes unless explicitly confirmed.
      const keepExistingEdited =
        existingCurrent?.source === "TEACHER_EDIT" && !params.options.confirmOverwriteEdited;

      if (!keepExistingEdited && existingCurrent) {
        await tx.notesVersion.updateMany({
          where: { lectureId: params.lectureId, status: "CURRENT" },
          data: { status: "SUPERSEDED" },
        });
      }

      const created = await tx.notesVersion.create({
        data: {
          lectureId: params.lectureId,
          transcriptVersionId: transcript.id,
          versionNumber: nextVersionNumber,
          source:
            nextVersionNumber === 1 && ctx.triggerType === "INITIAL_UPLOAD"
              ? "MACHINE"
              : "REPROCESS",
          status: keepExistingEdited ? "DRAFT" : "CURRENT",
          languageMode: notesLanguageMode,
          schemaVersion: generated.content.schemaVersion,
          contentJson: generated.content as unknown as Prisma.InputJsonValue,
          renderedMarkdown: generated.renderedMarkdown,
          providerId: generated.providerId,
          modelId: generated.modelId,
          processingRunId: ctx.runId,
          createdByUserId: null,
        },
      });

      if (!keepExistingEdited) {
        await tx.lecture.update({
          where: { id: params.lectureId },
          data: { activeNotesVersionId: created.id },
        });
      }
    });
  }

  async processRun(ctx: PipelineRunContext): Promise<void> {
    const lecture = await this.deps.prisma.lecture.findUnique({
      where: { id: ctx.lectureId },
      include: {
        subject: { select: { title: true } },
        ownerTeacher: { select: { displayName: true } },
        assets: {
          where: { kind: "ORIGINAL_AUDIO" },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    });
    if (!lecture || lecture.deletedAt !== null) {
      throw new ProcessingStageError("LECTURE_NOT_FOUND", "Lecture was deleted or missing.");
    }

    const processingRun = await this.deps.prisma.processingRun.findUnique({
      where: { id: ctx.runId },
      select: { providerSnapshot: true },
    });
    const notesOptions = this.extractNotesRunOptions(processingRun?.providerSnapshot);

    if (ctx.triggerType === "REPROCESS_NOTES") {
      try {
        await ctx.throwIfCancelled();
        let targetTranscriptId =
          notesOptions.transcriptVersionId ?? lecture.activeTranscriptVersionId;
        if (!targetTranscriptId) {
          const currentTranscript = await this.deps.prisma.transcriptVersion.findFirst({
            where: { lectureId: lecture.id, status: "CURRENT" },
            select: { id: true },
          });
          targetTranscriptId = currentTranscript?.id ?? null;
        }
        if (!targetTranscriptId) {
          throw new ProcessingStageError(
            "MISSING_TRANSCRIPT",
            "No transcript version is available for notes generation.",
          );
        }

        await this.deps.prisma.processingRun.update({
          where: { id: ctx.runId },
          data: {
            providerSnapshot: {
              ...(processingRun?.providerSnapshot &&
              typeof processingRun.providerSnapshot === "object" &&
              !Array.isArray(processingRun.providerSnapshot)
                ? processingRun.providerSnapshot
                : {}),
              ...(this.deps.notesProvider
                ? {
                    notes: {
                      providerId: this.deps.notesProvider.capabilities.providerId,
                      modelId: this.deps.notesProvider.capabilities.modelId,
                    },
                  }
                : {}),
            } as unknown as Prisma.InputJsonValue,
          },
        });

        await ctx.reportProgress({
          stage: "GENERATING_NOTES",
          progressPercent: 90,
          stageMessage: "Generating structured study notes from transcript",
        });

        await this.generateAndPersistNotes(ctx, {
          lectureId: lecture.id,
          lectureTitle: lecture.title,
          subjectTitle: lecture.subject.title,
          transcriptVersionId: targetTranscriptId,
          options: notesOptions,
        });

        if (this.deps.stageHookAfterTranscript) {
          await this.deps.stageHookAfterTranscript({
            lectureId: lecture.id,
            transcriptVersionId: targetTranscriptId,
            runId: ctx.runId,
          });
        }
        await ctx.throwIfCancelled();
        return;
      } catch (error) {
        if (
          error instanceof ProviderConfigurationError ||
          error instanceof NotesSchemaValidationError
        ) {
          throw new ProcessingStageError(error.code, error.message);
        }
        throw error;
      }
    }

    const originalAsset = lecture.assets[0];
    if (!originalAsset) {
      throw new ProcessingStageError(
        "MISSING_AUDIO_ASSET",
        "Original uploaded audio asset is missing for this lecture.",
      );
    }

    await this.deps.prisma.processingRun.update({
      where: { id: ctx.runId },
      data: {
        providerSnapshot: {
          preprocessor: {
            providerId: this.deps.preprocessor.capabilities.providerId,
            modelId: this.deps.preprocessor.capabilities.modelId,
          },
          stt: {
            providerId: this.deps.sttProvider.capabilities.providerId,
            modelId: this.deps.sttProvider.capabilities.modelId,
          },
          diarization: {
            providerId: this.deps.diarizationProvider.capabilities.providerId,
            modelId: this.deps.diarizationProvider.capabilities.modelId,
            supported: this.deps.diarizationProvider.capabilities.supportsDiarization,
          },
          ...(this.deps.notesProvider
            ? {
                notes: {
                  providerId: this.deps.notesProvider.capabilities.providerId,
                  modelId: this.deps.notesProvider.capabilities.modelId,
                },
              }
            : {}),
        } as unknown as Prisma.InputJsonValue,
      },
    });

    const materialized = await this.deps.storage.materializeLocalPath(originalAsset.storageKey);
    const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "slate-audio-work-"));

    try {
      await ctx.throwIfCancelled();
      await ctx.reportProgress({
        stage: "PREPROCESSING",
        progressPercent: 15,
        stageMessage: "Normalizing audio stream and detecting speech segments",
      });

      const preprocessed = await this.deps.preprocessor.preprocess({
        inputFilePath: materialized.localPath,
        workDir,
        denoiseEnabled: this.deps.config.preprocessingDenoiseEnabled,
        targetChunkSeconds: this.deps.config.preprocessingChunkSeconds,
        overlapSeconds: this.deps.config.preprocessingChunkOverlapSeconds,
      });

      await ctx.throwIfCancelled();

      // Persist canonical WAV artifact safely for future playback / inspection
      const preprocessedKey = `lectures/${lecture.id}/preprocessed/${ctx.runId}.wav`;
      const wavMeta = await this.deps.storage.putStream(
        preprocessedKey,
        createReadStream(preprocessed.canonicalWavPath),
        this.deps.config.maxAudioUploadBytes,
      );

      await this.deps.prisma.$transaction(async (tx) => {
        await tx.lectureAsset.upsert({
          where: { storageKey: preprocessedKey },
          create: {
            lectureId: lecture.id,
            kind: "PREPROCESSED_WAV",
            storageKey: preprocessedKey,
            mimeType: "audio/wav",
            originalFilename: `preprocessed-${ctx.runId}.wav`,
            sizeBytes: wavMeta.sizeBytes,
            sha256: wavMeta.sha256,
            durationMs: preprocessed.durationMs,
            sampleRate: preprocessed.sampleRate,
            channels: preprocessed.channels,
          },
          update: {
            sizeBytes: wavMeta.sizeBytes,
            sha256: wavMeta.sha256,
            durationMs: preprocessed.durationMs,
            sampleRate: preprocessed.sampleRate,
            channels: preprocessed.channels,
          },
        });
        await tx.lecture.update({
          where: { id: lecture.id },
          data: { durationMs: preprocessed.durationMs },
        });
      });

      // Transcribe chunks sequentially with rolling context tail
      const chunkResults: ChunkTranscriptionResult[] = [];
      let priorContext = "";
      const totalChunks = Math.max(1, preprocessed.chunks.length);

      for (let i = 0; i < preprocessed.chunks.length; i += 1) {
        const chunk = preprocessed.chunks[i]!;
        await ctx.throwIfCancelled();
        const pct = 35 + Math.round(((i + 0.5) / totalChunks) * 30);
        await ctx.reportProgress({
          stage: "TRANSCRIBING",
          progressPercent: pct,
          stageMessage: `Transcribing speech (chunk ${i + 1} of ${totalChunks})`,
        });

        const sttRes = await this.deps.sttProvider.transcribeChunk({
          chunkFilePath: chunk.filePath,
          chunkIndex: chunk.index,
          chunkStartMs: chunk.startMs,
          chunkDurationMs: chunk.durationMs,
          languageHint: lecture.languageHint as AudioLanguageHint,
          priorContextText: priorContext || undefined,
        });
        chunkResults.push(sttRes);

        const tailText = sttRes.segments
          .slice(-2)
          .map((s) => s.text)
          .join(" ")
          .trim();
        if (tailText) {
          priorContext = tailText.slice(-200);
        }
      }

      await ctx.throwIfCancelled();
      await ctx.reportProgress({
        stage: "DIARIZING",
        progressPercent: 75,
        stageMessage: this.deps.diarizationProvider.capabilities.supportsDiarization
          ? "Attributing teacher and student speaker turns"
          : "Finalizing speaker attribution metadata",
      });

      const diarization = await this.deps.diarizationProvider.diarize({
        audioFilePath: preprocessed.canonicalWavPath,
        durationMs: preprocessed.durationMs,
        languageHint: lecture.languageHint as AudioLanguageHint,
        teacherDisplayName: lecture.ownerTeacher.displayName,
      });

      await ctx.throwIfCancelled();

      const canonical = mergeChunkTranscriptsAndDiarization({
        languageHint: lecture.languageHint as AudioLanguageHint,
        chunks: preprocessed.chunks,
        chunkResults,
        diarization,
        teacherDisplayName: lecture.ownerTeacher.displayName,
        preprocessingProvenance: preprocessed.configSnapshot,
      });

      const transcriptVersionId = await this.deps.prisma.$transaction(async (tx) => {
        const latest = await tx.transcriptVersion.findFirst({
          where: { lectureId: lecture.id },
          orderBy: { versionNumber: "desc" },
          select: { versionNumber: true },
        });
        const nextVersionNumber = (latest?.versionNumber ?? 0) + 1;

        await tx.transcriptVersion.updateMany({
          where: { lectureId: lecture.id, status: "CURRENT" },
          data: { status: "SUPERSEDED" },
        });

        const version = await tx.transcriptVersion.create({
          data: {
            lectureId: lecture.id,
            versionNumber: nextVersionNumber,
            source:
              nextVersionNumber === 1 && ctx.triggerType === "INITIAL_UPLOAD"
                ? "MACHINE"
                : "REPROCESS",
            status: "CURRENT",
            languageDetected: canonical.languagesDetected,
            languageMode: canonical.languageMode,
            providerId: canonical.providerId,
            modelId: canonical.modelId,
            provenanceJson: canonical.provenance as unknown as Prisma.InputJsonValue,
            processingRunId: ctx.runId,
            createdByUserId: null,
          },
        });

        const speakerIdByProviderLabel = new Map<string, string>();
        for (const speaker of canonical.speakers) {
          const createdSpeaker = await tx.transcriptSpeaker.create({
            data: {
              transcriptVersionId: version.id,
              providerLabel: speaker.providerLabel,
              displayLabel: speaker.displayLabel,
              speakerKind: speaker.speakerKind,
              isPrimaryTeacher: speaker.isPrimaryTeacher,
              referenceMatchMethod: speaker.referenceMatchMethod,
            },
          });
          speakerIdByProviderLabel.set(speaker.providerLabel, createdSpeaker.id);
        }

        if (canonical.segments.length > 0) {
          await tx.transcriptSegment.createMany({
            data: canonical.segments.map((seg) => ({
              transcriptVersionId: version.id,
              sequenceNumber: seg.sequenceNumber,
              startMs: seg.startMs,
              endMs: seg.endMs,
              text: seg.text,
              languageCode: seg.languageCode,
              speakerId: seg.speakerProviderLabel
                ? (speakerIdByProviderLabel.get(seg.speakerProviderLabel) ?? null)
                : null,
              confidence: seg.confidence,
              isEdited: false,
              overlapGroup: seg.overlapGroup,
            })),
          });
        }

        await tx.lecture.update({
          where: { id: lecture.id },
          data: { activeTranscriptVersionId: version.id },
        });

        return version.id;
      });

      await ctx.throwIfCancelled();
      await ctx.reportProgress({
        stage: "GENERATING_NOTES",
        progressPercent: 90,
        stageMessage: "Preparing structured study notes",
      });

      await this.generateAndPersistNotes(ctx, {
        lectureId: lecture.id,
        lectureTitle: lecture.title,
        subjectTitle: lecture.subject.title,
        transcriptVersionId,
        options: notesOptions,
      });

      if (this.deps.stageHookAfterTranscript) {
        await this.deps.stageHookAfterTranscript({
          lectureId: lecture.id,
          transcriptVersionId,
          runId: ctx.runId,
        });
      }

      await ctx.throwIfCancelled();
    } catch (error) {
      if (
        error instanceof ProviderConfigurationError ||
        error instanceof NotesSchemaValidationError
      ) {
        throw new ProcessingStageError(error.code, error.message);
      }
      throw error;
    } finally {
      await materialized.cleanup().catch(() => {});
      await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}
