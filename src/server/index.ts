import express from "express";
import cors from "cors";
import path from "path";
import crypto from "crypto";
import { z } from "zod";
import heicConvert from "heic-convert";
import { config, settingsStore } from "./config";
import { StorageService } from "./services/storageService";
import { SchedulingQueue } from "./services/queueService";
import { PlatformDispatcher } from "./services/platformDispatcher";
import { SlackService } from "./services/slackService";
import { TikTokService } from "./services/tiktokService";
import { AudioMergeService } from "./services/audioMergeService";
import {
  ScheduleRequest,
  AppSettings,
  Asset,
  DefaultCaptions,
  TikTokSettings,
  InstagramSettings,
  GoogleServiceAccount,
} from "../shared/types";

const app = express();
app.use(cors());
app.use(express.json({ limit: "5mb" }));
app.use(express.static(path.join(process.cwd(), "public")));

const TIKTOK_SCOPES = ["user.info.basic", "video.upload"].join(",");

const storageService = new StorageService();
const slackService = new SlackService();
const tiktokService = new TikTokService(storageService);
const audioMergeService = new AudioMergeService(storageService);
const dispatcher = new PlatformDispatcher(tiktokService, slackService, audioMergeService);
const queue = new SchedulingQueue(dispatcher);
queue.start();

const scheduleSchema = z.object({
  assetId: z.string().min(1),
  platform: z.enum(["tiktok", "instagram"]),
  caption: z.string().optional().default(""),
  mediaType: z.enum(["photo", "reel"]),
  scheduledFor: z.string().datetime(),
  settings: z.record(z.string(), z.any()).optional(),
});

const tiktokSettingsSchema = z
  .object({
    allowDuet: z.boolean().optional(),
    allowStitch: z.boolean().optional(),
    commentDisabled: z.boolean().optional(),
    visibility: z.enum(["public", "friends", "private"]).optional(),
  })
  .strict();

const instagramSettingsSchema = z
  .object({
    shareToFeed: z.boolean().optional(),
    shareToStory: z.boolean().optional(),
    allowComments: z.boolean().optional(),
    brandedContent: z.boolean().optional(),
  })
  .strict();

const settingsSchema = z.object({
  port: z.union([z.string(), z.number()]).optional(),
  jobPollIntervalMs: z.union([z.string(), z.number()]).optional(),
  gcpProjectId: z.string().optional(),
  gcsBucket: z.string().optional(),
  googleCredentialsPath: z.string().optional(),
  googleServiceAccount: z
    .object({
      type: z.string().optional(),
      project_id: z.string().optional(),
      private_key_id: z.string().optional(),
      private_key: z.string().optional(),
      client_email: z.string().optional(),
      client_id: z.string().optional(),
      auth_uri: z.string().optional(),
      token_uri: z.string().optional(),
      auth_provider_x509_cert_url: z.string().optional(),
      client_x509_cert_url: z.string().optional(),
      universe_domain: z.string().optional(),
    })
    .strict()
    .optional(),
  tiktokAccessToken: z.string().optional(),
  tiktokOpenId: z.string().optional(),
  tiktokClientKey: z.string().optional(),
  tiktokClientSecret: z.string().optional(),
  tiktokRedirectUri: z.string().optional(),
  igRedirectUri: z.string().optional(),
  igBusinessAccountId: z.string().optional(),
  igAppId: z.string().optional(),
  igAppSecret: z.string().optional(),
  igAccessToken: z.string().optional(),
  slackBotToken: z.string().optional(),
  slackChannel: z.string().optional(),
  slackUserId: z.string().optional(),
  enableSlackNotifications: z.boolean().optional(),
  defaultCaptions: z.array(z.string()).length(3).optional(),
  defaultTikTokSettings: tiktokSettingsSchema.optional(),
  defaultInstagramSettings: instagramSettingsSchema.optional(),
});

type SettingsPayload = z.infer<typeof settingsSchema>;
type StringSettingKey = {
  [K in keyof AppSettings]-?: AppSettings[K] extends string | undefined ? K : never;
}[keyof AppSettings];

interface PreviewCacheEntry {
  buffer: Buffer;
  contentType: string;
}

interface TikTokTokenResponse {
  data?: {
    access_token?: string;
    open_id?: string;
    refresh_token?: string;
    scope?: string;
    expires_in?: number;
  };
  access_token?: string;
  open_id?: string;
  refresh_token?: string;
  scope?: string;
  expires_in?: number;
  error?: {
    code?: string | number;
    message?: string;
  };
  error_description?: string;
  message?: string;
}

const previewCache = new Map<string, PreviewCacheEntry>();
const PREVIEW_CACHE_LIMIT = 50;

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

app.get("/api/audio-tracks", async (_req, res, next) => {
  try {
    const tracks = await audioMergeService.listAudioTracks();
    res.json({ tracks });
  } catch (error) {
    next(error);
  }
});

app.get("/api/assets", async (req, res, next) => {
  try {
    const mediaType = req.query.mediaType as "photo" | "reel" | undefined;
    const assets = await storageService.listAssets(mediaType);
    res.json({ assets });
  } catch (error) {
    next(error);
  }
});

app.get("/api/jobs", (_req, res) => {
  res.json({ jobs: queue.list() });
});

app.post("/api/schedule", async (req, res, next) => {
  try {
    const payload = scheduleSchema.parse(req.body) as ScheduleRequest;
    const asset = await storageService.getAssetById(payload.assetId);
    if (!asset) {
      return res.status(404).json({ message: "Asset not found" });
    }
    const job = await queue.enqueue(payload, asset);
    res.status(201).json({ job });
  } catch (error) {
    next(error);
  }
});

app.post("/api/jobs/:id/run", async (req, res, next) => {
  try {
    const job = await queue.triggerNow(req.params.id);
    if (!job) {
      return res.status(404).json({ message: "Job not found" });
    }
    res.json({ job });
  } catch (error) {
    next(error);
  }
});

app.post("/api/jobs/run-all", async (_req, res, next) => {
  try {
    const jobs = await queue.runAllQueued();
    res.json({ jobs });
  } catch (error) {
    next(error);
  }
});

app.post("/api/jobs/clear", (_req, res) => {
  const removed = queue.clearQueue();
  res.json({ cleared: removed.length });
});

app.delete("/api/jobs/:id", (req, res) => {
  const deleted = queue.deleteJob(req.params.id);
  if (!deleted) {
    return res.status(404).json({ message: "Job not found" });
  }
  res.status(204).send();
});

app.get("/api/preview", async (req, res, next) => {
  try {
    const assetId = req.query.assetId as string | undefined;
    if (!assetId) {
      return res.status(400).json({ message: "assetId is required" });
    }
    const asset = await storageService.getAssetById(assetId);
    if (!asset) {
      return res.status(404).json({ message: "Asset not found" });
    }

    if (asset.mediaType === "reel") {
      const buffer = await storageService.downloadAsset(asset);
      if (!buffer) {
        return res.status(502).json({ message: "Unable to load video preview" });
      }
      res.setHeader("Content-Type", asset.contentType ?? "video/mp4");
      res.setHeader("Cache-Control", "public, max-age=300");
      res.send(buffer);
      return;
    }

    if (asset.mediaType !== "photo" || !isHeicAsset(asset)) {
      return res.redirect(asset.publicUrl);
    }

    const cacheKey = `${asset.id}:${asset.updatedAt}`;
    const cached = previewCache.get(cacheKey);
    if (cached) {
      res.setHeader("Content-Type", cached.contentType);
      res.setHeader("Cache-Control", "public, max-age=300");
      res.send(cached.buffer);
      return;
    }

    const buffer = await storageService.downloadAsset(asset);
    if (!buffer) {
      return res
        .status(502)
        .json({ message: "Unable to download asset for preview" });
    }

    const converted = (await heicConvert({
      buffer,
      format: "JPEG",
      quality: 0.85,
    })) as ArrayBuffer | Buffer;
    const jpeg = Buffer.isBuffer(converted)
      ? converted
      : Buffer.from(converted);

    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=300");
    res.send(jpeg);

    previewCache.set(cacheKey, { buffer: jpeg, contentType: "image/jpeg" });
    evictPreviewCacheIfNeeded();
  } catch (error) {
    next(error);
  }
});

app.get("/api/settings", (_req, res) => {
  res.json({ settings: settingsStore.getSettings() });
});

app.put("/api/settings", async (req, res, next) => {
  try {
    const payload = settingsSchema.parse(req.body);
    const normalized = normalizeSettingsPayload(payload);
    const settings = await settingsStore.update(normalized);
    res.json({ settings });
  } catch (error) {
    next(error);
  }
});

app.get("/auth/tiktok", (_req, res) => {
  const settings = settingsStore.getSettings();
  const { tiktokClientKey, tiktokRedirectUri } = settings;
  if (!tiktokClientKey || !tiktokRedirectUri) {
    return res
      .status(500)
      .send("TikTok client key and redirect URI must be set in Settings.");
  }

  const state = crypto.randomBytes(12).toString("hex");
  const authUrl =
    "https://www.tiktok.com/v2/auth/authorize/?" +
    `client_key=${encodeURIComponent(tiktokClientKey)}` +
    `&scope=${encodeURIComponent(TIKTOK_SCOPES)}` +
    `&response_type=code` +
    `&redirect_uri=${encodeURIComponent(tiktokRedirectUri)}` +
    `&state=${encodeURIComponent(state)}`;

  res.redirect(authUrl);
});

app.get("/auth/tiktok/callback", async (req, res) => {
  const code = req.query.code as string | undefined;
  if (!code) {
    return res.status(400).send("Missing TikTok authorization code.");
  }

  const settings = settingsStore.getSettings();
  const { tiktokClientKey, tiktokClientSecret, tiktokRedirectUri } = settings;
  if (!tiktokClientKey || !tiktokClientSecret || !tiktokRedirectUri) {
    return res
      .status(500)
      .send("TikTok client credentials or redirect URI missing in settings.");
  }

  try {
    const body = new URLSearchParams({
      client_key: tiktokClientKey,
      client_secret: tiktokClientSecret,
      code,
      grant_type: "authorization_code",
      redirect_uri: tiktokRedirectUri,
    });
    const response = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });

    const data = (await response.json()) as TikTokTokenResponse;
    console.log("TikTok Token Response:", data);

    if (!response.ok) {
      return res.status(response.status).json(data);
    }

    const accessToken = data.data?.access_token ?? data.access_token;
    const openId = data.data?.open_id ?? data.open_id;

    if (accessToken && openId) {
      await settingsStore.update({
        tiktokAccessToken: accessToken,
        tiktokOpenId: openId,
      });
      return res.send(
        "TikTok credentials saved. You can return to the scheduler.",
      );
    }

    res
      .status(500)
      .send("TikTok token response missing access token or open ID. Check logs.");
  } catch (error) {
    console.error("TikTok token exchange failed", error);
    res.status(500).send("Unable to exchange TikTok authorization code.");
  }
});

app.get("/auth/instagram/callback", async (req, res) => {
  const { code, error, error_description } = req.query as {
    code?: string;
    error?: string;
    error_description?: string;
  };

  if (error) {
    console.error("Instagram OAuth error:", { error, error_description });
    return res
      .status(400)
      .send(`OAuth error: ${error_description ?? error}`);
  }

  if (!code) {
    return res.status(400).send("Missing authorization code.");
  }

  const settings = settingsStore.getSettings();
  const clientId = process.env.FB_APP_ID ?? settings.igAppId;
  const clientSecret = process.env.FB_APP_SECRET ?? settings.igAppSecret;
  const redirectUri =
    process.env.IG_REDIRECT_URI ??
    settings.igRedirectUri ??
    `${req.protocol}://${req.get("host")}/auth/instagram/callback`;

  if (!clientId || !clientSecret) {
    return res
      .status(500)
      .send("Instagram app credentials are missing (app id/secret).");
  }

  try {
    const tokenParams = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      code,
    });

    const tokenResp = await fetch(
      `https://graph.facebook.com/v20.0/oauth/access_token?${tokenParams.toString()}`,
    );
    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      error?: unknown;
    };
    if (!tokenResp.ok || !tokenData.access_token) {
      console.error("Instagram token exchange failed", tokenData);
      return res.status(500).send("Unable to exchange Instagram auth code.");
    }

    const userAccessToken = tokenData.access_token;
    const pagesResp = await fetch(
      `https://graph.facebook.com/v20.0/me/accounts?access_token=${encodeURIComponent(userAccessToken)}`,
    );
    const pagesData = (await pagesResp.json()) as {
      data?: { id: string; access_token: string }[];
      error?: unknown;
    };
    const firstPage = pagesData.data?.[0];
    if (!firstPage) {
      console.error("No Facebook pages found for user", pagesData);
      return res.status(400).send("No Facebook pages found for this user.");
    }

    const pageAccessToken = firstPage.access_token;
    const pageId = firstPage.id;
    const igResp = await fetch(
      `https://graph.facebook.com/v20.0/${pageId}?fields=instagram_business_account&access_token=${encodeURIComponent(
        pageAccessToken,
      )}`,
    );
    const igData = (await igResp.json()) as {
      instagram_business_account?: { id?: string };
      error?: unknown;
    };
    const igUserId = igData.instagram_business_account?.id;
    if (!igUserId) {
      console.error("No Instagram business account connected", igData);
      return res
        .status(400)
        .send("No Instagram Business account connected to this page.");
    }

    await settingsStore.update({
      igAccessToken: pageAccessToken,
      igBusinessAccountId: igUserId,
      igAppId: clientId,
      igAppSecret: clientSecret,
      igRedirectUri: redirectUri,
    });

    res.send("Instagram Business account connected. You can close this window.");
  } catch (authError) {
    console.error(
      "Instagram callback error",
      authError instanceof Error ? authError.message : authError,
    );
    res.status(500).send("Error completing Instagram connection.");
  }
});

function normalizeSettingsPayload(input: SettingsPayload): Partial<AppSettings> {
  const normalized: Partial<AppSettings> = {};

  const assignString = (
    key: StringSettingKey,
    value: unknown,
  ): void => {
    if (typeof value !== "string") {
      if (value === undefined) {
        normalized[key] = undefined;
      }
      return;
    }
    const trimmed = value.trim();
    normalized[key] = trimmed.length > 0 ? trimmed : undefined;
  };

  if (input.port !== undefined) {
    normalized.port = Number(input.port);
  }
  if (input.jobPollIntervalMs !== undefined) {
    normalized.jobPollIntervalMs = Number(input.jobPollIntervalMs);
  }

  assignString("gcpProjectId", input.gcpProjectId);
  assignString("gcsBucket", input.gcsBucket);
  normalized.googleCredentialsPath = undefined;
  assignString("tiktokAccessToken", input.tiktokAccessToken);
  assignString("tiktokOpenId", input.tiktokOpenId);
  assignString("tiktokClientKey", input.tiktokClientKey);
  assignString("tiktokClientSecret", input.tiktokClientSecret);
  assignString("tiktokRedirectUri", input.tiktokRedirectUri);
  assignString("igRedirectUri", input.igRedirectUri);
  assignString("igBusinessAccountId", input.igBusinessAccountId);
  assignString("igAppId", input.igAppId);
  assignString("igAppSecret", input.igAppSecret);
  assignString("igAccessToken", input.igAccessToken);
  assignString("slackBotToken", input.slackBotToken);
  assignString("slackChannel", input.slackChannel);
  assignString("slackUserId", input.slackUserId);

  if (typeof input.enableSlackNotifications === "boolean") {
    normalized.enableSlackNotifications = input.enableSlackNotifications;
  }

  if (Array.isArray(input.defaultCaptions)) {
    normalized.defaultCaptions = normalizeCaptionsInput(input.defaultCaptions);
  }

  if (input.defaultTikTokSettings) {
    normalized.defaultTikTokSettings = normalizeTikTokSettings(
      input.defaultTikTokSettings,
    );
  }

  if (input.defaultInstagramSettings) {
    normalized.defaultInstagramSettings = normalizeInstagramSettings(
      input.defaultInstagramSettings,
    );
  }

  if (input.googleServiceAccount) {
    normalized.googleServiceAccount = normalizeGoogleServiceAccount(
      input.googleServiceAccount,
    );
    normalized.googleCredentialsPath = undefined;
  }

  return normalized;
}

const HEIC_EXTENSIONS = [".heic", ".heif"];
function isHeicAsset(asset: Asset): boolean {
  const name = asset.name.toLowerCase();
  const url = asset.publicUrl.toLowerCase();
  const type = asset.contentType?.toLowerCase() ?? "";
  return (
    HEIC_EXTENSIONS.some((ext) => name.endsWith(ext)) ||
    HEIC_EXTENSIONS.some((ext) => url.endsWith(ext)) ||
    type.includes("heic") ||
    type.includes("heif")
  );
}

function evictPreviewCacheIfNeeded(): void {
  if (previewCache.size <= PREVIEW_CACHE_LIMIT) return;
  const keys = previewCache.keys();
  const oldestKey = keys.next().value;
  if (oldestKey) {
    previewCache.delete(oldestKey);
  }
}

function normalizeCaptionsInput(values: string[]): DefaultCaptions {
  const normalized = ["", "", ""] as DefaultCaptions;
  for (let i = 0; i < normalized.length; i++) {
    const value = values[i];
    normalized[i] = typeof value === "string" ? value.trim() : "";
  }
  return normalized;
}

function normalizeTikTokSettings(input: TikTokSettings): TikTokSettings {
  const normalized: TikTokSettings = {};
  if (typeof input.allowDuet === "boolean") normalized.allowDuet = input.allowDuet;
  if (typeof input.allowStitch === "boolean") {
    normalized.allowStitch = input.allowStitch;
  }
  if (typeof input.commentDisabled === "boolean") {
    normalized.commentDisabled = input.commentDisabled;
  }
  if (input.visibility && ["public", "friends", "private"].includes(input.visibility)) {
    normalized.visibility = input.visibility;
  }
  return normalized;
}

function normalizeInstagramSettings(input: InstagramSettings): InstagramSettings {
  const normalized: InstagramSettings = {};
  if (typeof input.shareToFeed === "boolean") normalized.shareToFeed = input.shareToFeed;
  if (typeof input.shareToStory === "boolean") {
    normalized.shareToStory = input.shareToStory;
  }
  if (typeof input.allowComments === "boolean") {
    normalized.allowComments = input.allowComments;
  }
  if (typeof input.brandedContent === "boolean") {
    normalized.brandedContent = input.brandedContent;
  }
  return normalized;
}

function normalizeGoogleServiceAccount(
  input: Partial<GoogleServiceAccount>,
): GoogleServiceAccount | undefined {
  const stringField = (
    value: unknown,
    trimWhitespace = true,
  ): string | undefined => {
    if (typeof value !== "string") return undefined;
    return trimWhitespace ? value.trim() : value;
  };

  const normalized: GoogleServiceAccount = {
    type: stringField(input.type),
    project_id: stringField(input.project_id),
    private_key_id: stringField(input.private_key_id),
    private_key: stringField(input.private_key, false),
    client_email: stringField(input.client_email),
    client_id: stringField(input.client_id),
    auth_uri: stringField(input.auth_uri),
    token_uri: stringField(input.token_uri),
    auth_provider_x509_cert_url: stringField(input.auth_provider_x509_cert_url),
    client_x509_cert_url: stringField(input.client_x509_cert_url),
    universe_domain: stringField(input.universe_domain),
  };

  const hasValue = Object.values(normalized).some(
    (value) => typeof value === "string" && value.length > 0,
  );
  return hasValue ? normalized : undefined;
}

app.use(
  (err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error(err);
    res.status(500).json({ message: err.message ?? "Internal Server Error" });
  },
);

app.listen(config.port, () => {
  console.log(`Scheduler API listening on http://localhost:${config.port}`);
});
