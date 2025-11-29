import { ScheduledJob } from "../../shared/types";
import { TikTokService } from "./tiktokService";
import { AudioMergeService } from "./audioMergeService";
import { SlackService } from "./slackService";

export class PlatformDispatcher {
  constructor(
    private readonly tiktok: TikTokService,
    private readonly slack: SlackService,
    private readonly audioMerge: AudioMergeService,
  ) {}

  async handle(job: ScheduledJob): Promise<void> {
    const preparedJob = await this.prepareJob(job);
    if (job.platform === "tiktok") {
      console.info("[Dispatcher] TikTok publish started", {
        jobId: preparedJob.id,
        assetId: preparedJob.asset.id,
      });
      await this.tiktok.publish(preparedJob);
      await this.sleep(90_000);
      await this.slack.notifyTikTokPublished(preparedJob);
      return;
    }
    console.info("[Dispatcher] Instagram notify started", {
      jobId: preparedJob.id,
      assetId: preparedJob.asset.id,
    });
    await this.slack.notifyInstagramDraft(preparedJob);
  }

  private async prepareJob(job: ScheduledJob): Promise<ScheduledJob> {
    const audioTrackId = (job.settings as { audioTrackId?: string } | undefined)?.audioTrackId;
    const audioRandom = (job.settings as { audioRandom?: boolean } | undefined)?.audioRandom;
    const needsAudioMerge = audioTrackId || audioRandom;
    if (!needsAudioMerge) {
      return job;
    }
    if (job.mediaType !== "reel") {
      throw new Error("Audio merge is only supported for reels.");
    }

    const tracks = await this.audioMerge.listAudioTracks();
    if (!tracks.length) {
      throw new Error("No audio tracks are available.");
    }
    const selectedTrack =
      audioTrackId !== undefined && audioTrackId.length > 0
        ? tracks.find((track) => track.id === audioTrackId) ?? tracks[0]
        : tracks[Math.floor(Math.random() * tracks.length)];

    const mergedUrl = await this.audioMerge.mergeAndUpload(job.asset, selectedTrack, "Edited/");
    return {
      ...job,
      asset: {
        ...job.asset,
        publicUrl: mergedUrl,
        id: `${job.asset.id}-merged`,
      },
    };
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
