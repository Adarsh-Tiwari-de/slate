import { describe, expect, it } from "vitest";
import {
  CancellationRequestedError,
  DefaultMilestone4PipelineProcessor,
  type PipelineProgressUpdate,
} from "./pipeline.js";

describe("DefaultMilestone4PipelineProcessor", () => {
  it("advances cleanly through processing stages in monotonic order", async () => {
    const processor = new DefaultMilestone4PipelineProcessor({ stageDelayMs: 0 });
    const updates: PipelineProgressUpdate[] = [];

    await processor.processRun({
      lectureId: "00000000-0000-4000-8000-000000000001",
      runId: "00000000-0000-4000-8000-000000000002",
      triggerType: "INITIAL_UPLOAD",
      attemptNumber: 1,
      throwIfCancelled: async () => {},
      reportProgress: async (update) => {
        updates.push(update);
      },
    });

    expect(updates.map((u) => u.stage)).toEqual([
      "PREPROCESSING",
      "TRANSCRIBING",
      "DIARIZING",
      "GENERATING_NOTES",
    ]);
    expect(updates.map((u) => u.progressPercent)).toEqual([15, 45, 70, 90]);
  });

  it("halts immediately when cancellation is signaled mid-run", async () => {
    const processor = new DefaultMilestone4PipelineProcessor({ stageDelayMs: 0 });
    const updates: PipelineProgressUpdate[] = [];
    let cancelAfterFirst = false;

    await expect(
      processor.processRun({
        lectureId: "00000000-0000-4000-8000-000000000001",
        runId: "00000000-0000-4000-8000-000000000002",
        triggerType: "INITIAL_UPLOAD",
        attemptNumber: 1,
        throwIfCancelled: async () => {
          if (cancelAfterFirst) {
            throw new CancellationRequestedError();
          }
        },
        reportProgress: async (update) => {
          updates.push(update);
          cancelAfterFirst = true;
        },
      }),
    ).rejects.toBeInstanceOf(CancellationRequestedError);

    expect(updates).toHaveLength(1);
    expect(updates[0]!.stage).toBe("PREPROCESSING");
  });
});
