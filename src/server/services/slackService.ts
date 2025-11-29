import { WebClient } from "@slack/web-api";
import { settingsStore } from "../config";
import { ScheduledJob } from "../../shared/types";

export class SlackService {
  async notifyInstagramDraft(job: ScheduledJob): Promise<void> {
    const message = buildInstagramMessage(job);
    const settings = settingsStore.getSettings();

    if (
      !settings.enableSlackNotifications ||
      !settings.slackBotToken ||
      !settings.slackChannel
    ) {
      console.info("[Slack] Notification (simulated):", message.text);
      return;
    }

    const client = new WebClient(settings.slackBotToken);
    await client.chat.postMessage({
      channel: settings.slackChannel,
      text: message.text,
      blocks: message.blocks,
    });
  }

  async notifyTikTokPublished(job: ScheduledJob): Promise<void> {
    const message = buildTikTokMessage(job);
    const settings = settingsStore.getSettings();

    if (
      !settings.enableSlackNotifications ||
      !settings.slackBotToken ||
      !settings.slackChannel
    ) {
      console.info("[Slack] Notification (simulated):", message.text);
      return;
    }

    const client = new WebClient(settings.slackBotToken);
    await client.chat.postMessage({
      channel: settings.slackChannel,
      text: message.text,
      blocks: message.blocks,
    });
  }
}

function buildInstagramMessage(job: ScheduledJob) {
  const text = job.caption?.trim() ?? "";
  const blocks = [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: text.length > 0 ? text : "(empty caption)",
      },
    },
  ];

  return { text, blocks };
}

function buildTikTokMessage(job: ScheduledJob) {
  const text = job.caption?.trim() ?? "";
  const blocks = [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: text.length > 0 ? text : "(empty caption)",
      },
    },
  ];

  return { text, blocks };
}
