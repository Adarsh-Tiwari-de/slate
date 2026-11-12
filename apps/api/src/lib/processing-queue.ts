import {
  buildLectureProgressChannel,
  LECTURE_PROCESSING_QUEUE_NAME,
  ProcessingProgressEventSchema,
  type LectureProcessingJobPayload,
  type ProcessingProgressEvent,
} from "@slate/contracts";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import type { Logger } from "pino";

export interface ProcessingQueueClient {
  enqueueProcessingRun(payload: LectureProcessingJobPayload): Promise<void>;
  removeQueuedRun(runId: string): Promise<void>;
  publishProgressEvent(event: ProcessingProgressEvent): Promise<void>;
  subscribeLectureEvents(
    lectureId: string,
    onEvent: (event: ProcessingProgressEvent) => void,
  ): Promise<() => Promise<void>>;
  close(): Promise<void>;
}

export interface RedisProcessingQueueOptions {
  redisUrl: string;
  queuePrefix: string;
  maxAttempts: number;
  logger: Logger;
}

export class RedisBullmqProcessingQueueClient implements ProcessingQueueClient {
  private readonly queueConnection: Redis;
  private readonly publisherRedis: Redis;
  private readonly bullQueue: Queue<LectureProcessingJobPayload>;
  private subscriberRedis: Redis | null = null;
  private readonly channelListeners = new Map<string, Set<(rawMessage: string) => void>>();
  private closed = false;

  constructor(private readonly options: RedisProcessingQueueOptions) {
    this.queueConnection = new Redis(options.redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      lazyConnect: true,
    });
    this.publisherRedis = new Redis(options.redisUrl, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      lazyConnect: true,
    });
    this.queueConnection.on("error", (err) => {
      if (!this.closed) {
        this.options.logger.warn({ err }, "BullMQ queue Redis connection error");
      }
    });
    this.publisherRedis.on("error", (err) => {
      if (!this.closed) {
        this.options.logger.warn({ err }, "Processing progress publisher Redis error");
      }
    });

    this.bullQueue = new Queue<LectureProcessingJobPayload>(LECTURE_PROCESSING_QUEUE_NAME, {
      connection: this.queueConnection,
      prefix: options.queuePrefix,
      defaultJobOptions: {
        attempts: options.maxAttempts,
        backoff: {
          type: "exponential",
          delay: 1500,
        },
        removeOnComplete: 200,
        removeOnFail: 200,
      },
    });
  }

  async enqueueProcessingRun(payload: LectureProcessingJobPayload): Promise<void> {
    await this.bullQueue.add("process-lecture", payload, {
      jobId: payload.runId,
    });
  }

  async removeQueuedRun(runId: string): Promise<void> {
    const job = await this.bullQueue.getJob(runId);
    if (!job) {
      return;
    }
    const state = await job.getState();
    if (state === "waiting" || state === "delayed" || state === "prioritized") {
      await job.remove();
    }
  }

  async publishProgressEvent(event: ProcessingProgressEvent): Promise<void> {
    if (this.publisherRedis.status === "wait") {
      await this.publisherRedis.connect();
    }
    const channel = buildLectureProgressChannel(this.options.queuePrefix, event.lectureId);
    await this.publisherRedis.publish(channel, JSON.stringify(event));
  }

  private async ensureSubscriber(): Promise<Redis> {
    if (this.subscriberRedis) {
      if (this.subscriberRedis.status === "wait") {
        await this.subscriberRedis.connect();
      }
      return this.subscriberRedis;
    }

    const sub = new Redis(this.options.redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      lazyConnect: true,
    });
    sub.on("error", (err) => {
      if (!this.closed) {
        this.options.logger.warn({ err }, "SSE subscriber Redis connection error");
      }
    });
    sub.on("message", (channel, message) => {
      const listeners = this.channelListeners.get(channel);
      if (!listeners) {
        return;
      }
      for (const listener of listeners) {
        listener(message);
      }
    });

    await sub.connect();
    this.subscriberRedis = sub;
    return sub;
  }

  async subscribeLectureEvents(
    lectureId: string,
    onEvent: (event: ProcessingProgressEvent) => void,
  ): Promise<() => Promise<void>> {
    const sub = await this.ensureSubscriber();
    const channel = buildLectureProgressChannel(this.options.queuePrefix, lectureId);
    let listeners = this.channelListeners.get(channel);
    const isFirstListener = !listeners || listeners.size === 0;
    if (!listeners) {
      listeners = new Set();
      this.channelListeners.set(channel, listeners);
    }

    const handler = (raw: string): void => {
      try {
        const parsed = ProcessingProgressEventSchema.safeParse(JSON.parse(raw));
        if (parsed.success) {
          onEvent(parsed.data);
        }
      } catch {
        // Ignore malformed pubsub frames
      }
    };

    listeners.add(handler);
    if (isFirstListener) {
      await sub.subscribe(channel);
    }

    return async () => {
      const set = this.channelListeners.get(channel);
      if (!set) {
        return;
      }
      set.delete(handler);
      if (set.size === 0) {
        this.channelListeners.delete(channel);
        if (this.subscriberRedis && !this.closed) {
          await this.subscriberRedis.unsubscribe(channel).catch(() => {});
        }
      }
    };
  }

  async close(): Promise<void> {
    this.closed = true;
    this.channelListeners.clear();
    await this.bullQueue.close().catch(() => {});
    this.queueConnection.disconnect();
    this.publisherRedis.disconnect();
    if (this.subscriberRedis) {
      this.subscriberRedis.disconnect();
      this.subscriberRedis = null;
    }
  }
}
