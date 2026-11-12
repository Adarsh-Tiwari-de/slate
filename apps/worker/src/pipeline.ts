import type { LectureProcessingStatus, ProcessingTriggerType } from "@slate/contracts";

export class CancellationRequestedError extends Error {
  constructor(message = "Processing cancelled.") {
    super(message);
    this.name = "CancellationRequestedError";
  }
}

export class ProcessingStageError extends Error {
  readonly errorCode: string;

  constructor(errorCode: string, message: string) {
    super(message);
    this.name = "ProcessingStageError";
    this.errorCode = errorCode;
  }
}

export interface PipelineProgressUpdate {
  stage: LectureProcessingStatus;
  progressPercent: number;
  stageMessage: string;
}

export interface PipelineRunContext {
  lectureId: string;
  runId: string;
  triggerType: ProcessingTriggerType;
  attemptNumber: number;
  reportProgress(update: PipelineProgressUpdate): Promise<void>;
  throwIfCancelled(): Promise<void>;
}

export interface LecturePipelineProcessor {
  processRun(ctx: PipelineRunContext): Promise<void>;
}

export class DefaultMilestone4PipelineProcessor implements LecturePipelineProcessor {
  private readonly stageDelayMs: number;

  constructor(options: { stageDelayMs?: number } = {}) {
    this.stageDelayMs = options.stageDelayMs ?? 150;
  }

  async processRun(ctx: PipelineRunContext): Promise<void> {
    const stages: readonly PipelineProgressUpdate[] = [
      { stage: "PREPROCESSING", progressPercent: 15, stageMessage: "Preparing audio stream" },
      { stage: "TRANSCRIBING", progressPercent: 45, stageMessage: "Transcribing lecture speech" },
      { stage: "DIARIZING", progressPercent: 70, stageMessage: "Identifying speakers" },
      { stage: "GENERATING_NOTES", progressPercent: 90, stageMessage: "Drafting structured notes" },
    ];

    for (const step of stages) {
      await ctx.throwIfCancelled();
      await ctx.reportProgress(step);
      if (this.stageDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.stageDelayMs));
      }
    }

    await ctx.throwIfCancelled();
  }
}
