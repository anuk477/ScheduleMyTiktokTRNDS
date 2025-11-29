import {
  Asset,
  ScheduledJob,
  ScheduleRequest,
  ProcessingState,
  AppSettings,
} from "../../shared/types";
import { PlatformDispatcher } from "./platformDispatcher";
import { settingsStore } from "../config";
import { randomUUID } from "crypto";

export class SchedulingQueue {
  private jobs = new Map<string, ScheduledJob>();
  private timer?: NodeJS.Timeout;
  private pollIntervalMs: number;

  constructor(private readonly dispatcher: PlatformDispatcher) {
    this.pollIntervalMs = settingsStore.getSettings().jobPollIntervalMs;
    settingsStore.on("change", (settings) => this.handleSettingsChange(settings));
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), this.pollIntervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  list(): ScheduledJob[] {
    return Array.from(this.jobs.values()).sort((a, b) =>
      a.scheduledFor.localeCompare(b.scheduledFor),
    );
  }

  async enqueue(payload: ScheduleRequest, asset: Asset): Promise<ScheduledJob> {
    const now = new Date().toISOString();
    const job: ScheduledJob = {
      id: randomUUID(),
      asset,
      caption: payload.caption,
      platform: payload.platform,
      mediaType: payload.mediaType,
      scheduledFor: payload.scheduledFor,
      settings: payload.settings,
      state: "queued",
      createdAt: now,
      updatedAt: now,
    };
    this.jobs.set(job.id, job);
    console.info("[Queue] Enqueued job", {
      id: job.id,
      platform: job.platform,
      scheduledFor: job.scheduledFor,
    });
    return job;
  }

  async triggerNow(id: string): Promise<ScheduledJob | undefined> {
    const job = this.jobs.get(id);
    if (!job) return undefined;
    await this.processJob(job);
    return job;
  }

  async runAllQueued(): Promise<ScheduledJob[]> {
    const queued = this.list().filter((job) => job.state === "queued");
    await Promise.all(queued.map((job) => this.processJob(job)));
    return queued;
  }

  clearQueue(): ScheduledJob[] {
    const removed = Array.from(this.jobs.values());
    this.jobs.clear();
    return removed;
  }

  deleteJob(id: string): boolean {
    return this.jobs.delete(id);
  }

  private async tick(): Promise<void> {
    const now = Date.now();
    const dueJobs = this.list().filter(
      (job) => job.state === "queued" && Date.parse(job.scheduledFor) <= now,
    );
    await Promise.all(dueJobs.map((job) => this.processJob(job)));
  }

  private handleSettingsChange(settings: AppSettings): void {
    if (settings.jobPollIntervalMs === this.pollIntervalMs) {
      return;
    }
    this.pollIntervalMs = settings.jobPollIntervalMs;
    this.stop();
    this.start();
  }

  private async processJob(job: ScheduledJob): Promise<void> {
    console.info("[Queue] Processing job", { id: job.id, platform: job.platform });
    job.state = "processing";
    job.updatedAt = new Date().toISOString();

    try {
      await this.dispatcher.handle(job);
      this.complete(job);
    } catch (error) {
      this.fail(job, error);
    }
  }

  private complete(job: ScheduledJob): void {
    job.state = "completed";
    job.updatedAt = new Date().toISOString();
    this.jobs.delete(job.id);
    console.info("[Queue] Completed job", { id: job.id, platform: job.platform });
  }

  private fail(job: ScheduledJob, error: unknown): void {
    job.state = "failed";
    job.error =
      error instanceof Error ? error.message : "Unknown processing error";
    job.updatedAt = new Date().toISOString();
    this.jobs.delete(job.id);
    console.error("[Queue] Job failed", {
      id: job.id,
      platform: job.platform,
      error:
        error instanceof Error ? { message: error.message, stack: error.stack } : error,
    });
  }
}
