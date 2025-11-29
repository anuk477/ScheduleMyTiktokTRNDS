import path from "path";
import { ScheduledJob, TikTokSettings } from "../../shared/types";
import { settingsStore } from "../config";
import { StorageService } from "./storageService";

const TIKTOK_CONTENT_ENDPOINT = "https://open.tiktokapis.com/v2/post/publish/inbox/video/init/";

type TikTokPublishResponse = {
  data?: {
    publish_id?: string;
    error_code?: number;
    description?: string;
  };
  error?: {
    code?: number | string;
    message?: string;
  };
  error_description?: string;
  message?: string;
};

type TikTokPostInfo = {
  title: string;
  privacy_level: "PUBLIC" | "FRIENDS" | "PRIVATE";
  disable_duet?: boolean;
  disable_stitch?: boolean;
  disable_comment?: boolean;
};

export class TikTokService {
  constructor(private readonly storage: StorageService) {}

  async publish(job: ScheduledJob): Promise<void> {
    const { tiktokAccessToken, tiktokOpenId, defaultTikTokSettings, defaultCaptions } =
      settingsStore.getSettings();
    this.assertCredentials(tiktokAccessToken, tiktokOpenId);

    const jobSettings = (job.settings as TikTokSettings | undefined) ?? {};
    const defaults = defaultTikTokSettings ?? {};
    const mediaUrl = await this.ensurePublicUrl(job.asset);
    const caption = this.resolveCaption(job.caption, defaultCaptions, job.asset.name);
    // Use the same, clipped caption for both TikTok text + title fields so it shows in-app.
    const publishCaption = this.buildTikTokTitle(caption, job.asset.name);

    const payload = {
      open_id: tiktokOpenId!,
      text: publishCaption,
      post_info: this.buildPostInfo(jobSettings, defaults, job, publishCaption),
      source_info:
        job.mediaType === "reel"
          ? { source: "PULL_FROM_URL" as const, video_url: mediaUrl }
          : { source: "PULL_FROM_URL" as const, image_url: mediaUrl },
    };

    console.info("[TikTok] Publishing", {
      openId: tiktokOpenId,
      assetId: job.asset.id,
      mediaType: job.mediaType,
      scheduledFor: job.scheduledFor,
      postInfo: payload.post_info,
    });

    const response = await fetch(TIKTOK_CONTENT_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tiktokAccessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    });

    const { parsed: result, rawBody, contentType } = await this.readResponse(response);
    const parseFailed = result === null;
    const parsedResult = result ?? {};

    if (!response.ok || this.hasError(parsedResult) || parseFailed) {
      const message = this.describeError(
        parsedResult,
        response.status,
        rawBody,
        contentType,
        parseFailed,
      );
      console.error("[TikTok] Publish failed", {
        payload,
        response: parsedResult,
        status: response.status,
        contentType,
        bodyPreview: this.truncate(rawBody),
      });
      throw new Error(message);
    }

    console.info("[TikTok] Content published", {
      publishId: parsedResult.data?.publish_id,
      scheduledFor: job.scheduledFor,
      assetId: job.asset.id,
    });
  }

  private hasError(result: TikTokPublishResponse): boolean {
    const errorCode = result.error?.code;
    if (typeof errorCode === "number") return errorCode !== 0;
    if (typeof errorCode === "string") return errorCode.toLowerCase() !== "ok";

    const dataError = result.data?.error_code;
    if (typeof dataError === "number") return dataError !== 0;

    return false;
  }

  private describeError(
    result: TikTokPublishResponse,
    status: number,
    rawBody?: string,
    contentType?: string,
    parseFailed?: boolean,
  ): string {
    const code =
      result.error?.code ??
      (typeof result.data?.error_code === "number" ? result.data.error_code : undefined);
    const message =
      result.error?.message ??
      result.message ??
      result.error_description ??
      result.data?.description ??
      (parseFailed ? "Unable to parse TikTok response body" : undefined);
    const bodyInfo =
      rawBody && rawBody.trim().length > 0
        ? `Response body (${contentType ?? "unknown"}): ${this.truncate(rawBody)}`
        : undefined;
    const parts = [
      `TikTok publish failed (status ${status}${code !== undefined ? `, code ${code}` : ""})`,
      message,
      bodyInfo,
    ].filter(Boolean);
    return parts.join(": ");
  }

  private buildPostInfo(
    jobSettings: TikTokSettings,
    defaults: TikTokSettings,
    job: ScheduledJob,
    caption: string,
  ): TikTokPostInfo {
    const postInfo: TikTokPostInfo = {
      title: caption,
      privacy_level: this.resolveTikTokPrivacy(jobSettings, defaults),
    };

    const allowDuet = this.resolveBoolean("allowDuet", jobSettings, defaults);
    if (allowDuet !== undefined) {
      postInfo.disable_duet = !allowDuet;
    }

    const allowStitch = this.resolveBoolean("allowStitch", jobSettings, defaults);
    if (allowStitch !== undefined) {
      postInfo.disable_stitch = !allowStitch;
    }

    const commentDisabled = this.resolveBoolean("commentDisabled", jobSettings, defaults);
    if (commentDisabled !== undefined) {
      postInfo.disable_comment = commentDisabled;
    }

    return postInfo;
  }

  private buildTikTokTitle(caption: string, fallback: string): string {
    const maxLength = 150; // TikTok caption/title limit
    const text = caption.trim();
    if (text.length === 0) return "";
    return text.length > maxLength ? text.slice(0, maxLength) : text;
  }

  private resolveBoolean(
    key: keyof TikTokSettings,
    jobSettings: TikTokSettings,
    defaults: TikTokSettings,
  ): boolean | undefined {
    const jobValue = jobSettings[key];
    if (typeof jobValue === "boolean") return jobValue;
    const defaultValue = defaults[key];
    if (typeof defaultValue === "boolean") return defaultValue;
    return undefined;
  }

  private resolveTikTokPrivacy(
    jobSettings: TikTokSettings,
    defaults: TikTokSettings,
  ): "PUBLIC" | "FRIENDS" | "PRIVATE" {
    const visibility = jobSettings.visibility ?? defaults.visibility ?? "public";
    switch (visibility) {
      case "friends":
        return "FRIENDS";
      case "private":
        return "PRIVATE";
      default:
        return "PUBLIC";
    }
  }

  private assertCredentials(accessToken?: string, openId?: string): void {
    if (!accessToken || accessToken.trim().length === 0) {
      throw new Error("TikTok access token is missing. Connect your TikTok account in Settings.");
    }
    if (!openId || openId.trim().length === 0) {
      throw new Error("TikTok Open ID is missing. Reconnect TikTok in Settings.");
    }
  }

  // Inbox upload/publish helpers removed to revert to single call flow

  private isDriveUrl(url: string): boolean {
    return url.includes("drive.google.com");
  }

  private async ensurePublicUrl(jobAsset: ScheduledJob["asset"]): Promise<string> {
    if (!this.isDriveUrl(jobAsset.publicUrl)) return jobAsset.publicUrl;
    if (!this.storage.hasBucket()) return jobAsset.publicUrl;

    try {
      const buffer = await this.storage.downloadAsset(jobAsset);
      if (!buffer) return jobAsset.publicUrl;
      const ext = path.extname(jobAsset.id) || inferExtension(jobAsset.contentType);
      const safeName = jobAsset.id.replace(/[^a-zA-Z0-9._-]/g, "_");
      const fileName = `tiktok/${safeName}${
        ext && !safeName.endsWith(ext) ? ext : ""
      }`;
      const publicUrl = await this.storage.uploadBufferToBucketOnly(
        fileName,
        buffer,
        jobAsset.contentType ?? "application/octet-stream",
      );
      return publicUrl;
    } catch (error) {
      console.warn(
        "Failed to rehost asset for TikTok publish, falling back to original URL",
        {
          assetId: jobAsset.id,
          error,
        },
      );
      return jobAsset.publicUrl;
    }
  }

  private async readResponse(
    response: Response,
  ): Promise<{ parsed: TikTokPublishResponse | null; rawBody: string; contentType: string }> {
    const contentType = response.headers.get("content-type") ?? "";
    const rawBody = await response.text();
    try {
      const parsed = JSON.parse(rawBody) as TikTokPublishResponse;
      return { parsed, rawBody, contentType };
    } catch (error) {
      console.warn("[TikTok] Non-JSON response received", {
        status: response.status,
        contentType,
        bodyPreview: this.truncate(rawBody),
        error: error instanceof Error ? error.message : error,
      });
      return { parsed: null, rawBody, contentType };
    }
  }

  private truncate(value: string, max = 300): string {
    if (value.length <= max) return value;
    return `${value.slice(0, max)}...`;
  }

  private resolveCaption(
    caption: string | undefined,
    defaults: string[],
    assetName: string,
  ): string {
    // Respect an explicitly provided caption, even if blank.
    if (caption !== undefined) return caption.trim();

    const firstDefault = defaults.find((entry) => entry && entry.trim().length > 0)?.trim();
    if (firstDefault) return this.applyCaptionTemplate(firstDefault, assetName);

    return "";
  }

  private applyCaptionTemplate(template: string, assetName: string): string {
    const placeholder = "{ShoeName}";
    const baseName = this.stripExtension(assetName);
    return template.split(placeholder).join(baseName).trim();
  }

  private stripExtension(name: string): string {
    const lastDot = name.lastIndexOf(".");
    if (lastDot <= 0) return name;
    return name.slice(0, lastDot);
  }
}

function inferExtension(contentType?: string): string {
  if (!contentType) return "";
  if (contentType.includes("mp4")) return ".mp4";
  if (contentType.includes("quicktime")) return ".mov";
  if (contentType.includes("jpeg")) return ".jpg";
  if (contentType.includes("png")) return ".png";
  if (contentType.includes("webp")) return ".webp";
  return "";
}
