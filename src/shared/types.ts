export type Platform = "tiktok" | "instagram";

export type MediaType = "photo" | "reel";

export interface Asset {
  id: string;
  name: string;
  mediaType: MediaType;
  contentType: string;
  publicUrl: string;
  size: number;
  updatedAt: string;
}

export interface TikTokSettings {
  allowDuet?: boolean;
  allowStitch?: boolean;
  commentDisabled?: boolean;
  visibility?: "public" | "friends" | "private";
}

export interface InstagramSettings {
  shareToFeed?: boolean;
  shareToStory?: boolean;
  allowComments?: boolean;
  brandedContent?: boolean;
}

export interface AudioSettings {
  audioTrackId?: string;
  audioRandom?: boolean;
}

export type PlatformSettings =
  | { platform: "tiktok"; settings: TikTokSettings }
  | { platform: "instagram"; settings: InstagramSettings };

export interface ScheduleRequest {
  assetId: string;
  platform: Platform;
  caption: string;
  scheduledFor: string;
  mediaType: MediaType;
  settings?: TikTokSettings & InstagramSettings & AudioSettings;
}

export type ProcessingState = "queued" | "processing" | "completed" | "failed";

export interface ScheduledJob {
  id: string;
  asset: Asset;
  platform: Platform;
  caption: string;
  mediaType: MediaType;
  scheduledFor: string;
  settings?: TikTokSettings & InstagramSettings & AudioSettings;
  state: ProcessingState;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export type DefaultCaptions = [string, string, string];

export interface GoogleServiceAccount {
  type?: string;
  project_id?: string;
  private_key_id?: string;
  private_key?: string;
  client_email?: string;
  client_id?: string;
  auth_uri?: string;
  token_uri?: string;
  auth_provider_x509_cert_url?: string;
  client_x509_cert_url?: string;
  universe_domain?: string;
}

export interface AppSettings {
  port: number;
  jobPollIntervalMs: number;
  gcpProjectId?: string;
  gcsBucket?: string;
  googleCredentialsPath?: string;
  googleServiceAccount?: GoogleServiceAccount;
  tiktokAccessToken?: string;
  tiktokOpenId?: string;
  tiktokClientKey?: string;
  tiktokClientSecret?: string;
  tiktokRedirectUri?: string;
  igRedirectUri?: string;
  igBusinessAccountId?: string;
  igAppId?: string;
  igAppSecret?: string;
  igAccessToken?: string;
  slackBotToken?: string;
  slackChannel?: string;
  slackUserId?: string;
  enableSlackNotifications: boolean;
  defaultCaptions: DefaultCaptions;
  defaultTikTokSettings?: TikTokSettings;
  defaultInstagramSettings?: InstagramSettings;
}
