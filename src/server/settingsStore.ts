import { EventEmitter } from "events";
import { promises as fs, existsSync, readFileSync } from "fs";
import path from "path";
import {
  CreateSecretCommand,
  GetSecretValueCommand,
  PutSecretValueCommand,
  SecretsManagerClient,
} from "@aws-sdk/client-secrets-manager";
import type {
  AppSettings,
  DefaultCaptions,
  GoogleServiceAccount,
} from "../shared/types";

const SETTINGS_PATH = path.join(process.cwd(), "data", "settings.json");
const CAPTION_SLOTS = 3;
const SECRET_KEYS: (keyof AppSettings)[] = [
  "googleServiceAccount",
  "googleCredentialsPath",
  "gcpProjectId",
  "gcsBucket",
  "tiktokAccessToken",
  "tiktokOpenId",
  "tiktokClientKey",
  "tiktokClientSecret",
  "igAppSecret",
  "igAccessToken",
  "igBusinessAccountId",
  "tiktokRedirectUri",
  "igRedirectUri",
  "slackBotToken",
  "slackChannel",
  "slackUserId",
];

const createEmptyCaptions = (): DefaultCaptions => ["", "", ""];

// Extract a string setting, handling Secrets Manager JSON blobs mapped into env vars.
const envSetting = (envName: string): string | undefined =>
  resolveEnvValue(process.env[envName], envName);

const resolveEnvValue = (
  rawValue: string | undefined,
  key: string,
): string | undefined => {
  if (!rawValue) return undefined;

  const fromJson = extractFromJsonObject(rawValue, key);
  const normalized = (fromJson ?? rawValue).trim();
  return normalized.length > 0 ? normalized : undefined;
};

const extractFromJsonObject = (
  rawValue: string,
  key: string,
): string | undefined => {
  const parsed = safeParseObject(rawValue);
  if (!parsed) return undefined;

  const match = findObjectValue(parsed, key);
  if (typeof match === "string") {
    const trimmed = match.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return undefined;
};

const safeParseObject = (rawValue: string): Record<string, unknown> | undefined => {
  try {
    const parsed = JSON.parse(rawValue);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return undefined;
  } catch {
    return undefined;
  }
};

const normalizeKey = (value: string): string =>
  value.toLowerCase().replace(/[^a-z0-9]/g, "");

const findObjectValue = (
  object: Record<string, unknown>,
  key: string,
): unknown => {
  const normalizedTarget = normalizeKey(key);
  for (const [candidateKey, value] of Object.entries(object)) {
    if (normalizeKey(candidateKey) === normalizedTarget) {
      return value;
    }
  }
  return undefined;
};

const secretsManagerClient = new SecretsManagerClient({
  region: process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION,
});

const normalizeServiceAccount = (
  value: unknown,
): GoogleServiceAccount | undefined => {
  if (!value || typeof value !== "object") return undefined;
  const source = value as Record<string, unknown>;

  const stringField = (
    key: keyof GoogleServiceAccount,
    trimWhitespace = true,
  ): string | undefined => {
    const raw = source[key];
    if (typeof raw !== "string") return undefined;
    return trimWhitespace ? raw.trim() : raw;
  };

  const normalized: GoogleServiceAccount = {
    type: stringField("type"),
    project_id: stringField("project_id"),
    private_key_id: stringField("private_key_id"),
    private_key: stringField("private_key", false),
    client_email: stringField("client_email"),
    client_id: stringField("client_id"),
    auth_uri: stringField("auth_uri"),
    token_uri: stringField("token_uri"),
    auth_provider_x509_cert_url: stringField("auth_provider_x509_cert_url"),
    client_x509_cert_url: stringField("client_x509_cert_url"),
    universe_domain: stringField("universe_domain"),
  };

  const hasValues = Object.values(normalized).some(
    (field) => typeof field === "string" && field.length > 0,
  );
  return hasValues ? normalized : undefined;
};

const parseServiceAccountJson = (
  raw?: string,
): GoogleServiceAccount | undefined => {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return normalizeServiceAccount(parsed);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn("Unable to parse service account JSON:", message);
    return undefined;
  }
};

const defaultSettings: AppSettings = {
  port: Number(process.env.PORT ?? 4000),
  jobPollIntervalMs: Number(process.env.JOB_POLL_INTERVAL_MS ?? 5000),
  gcpProjectId: envSetting("GCP_PROJECT_ID"),
  gcsBucket: envSetting("GCS_BUCKET"),
  googleCredentialsPath: undefined,
  googleServiceAccount: parseServiceAccountJson(envSetting("GOOGLE_SERVICE_ACCOUNT_JSON")),
  tiktokAccessToken: envSetting("TIKTOK_ACCESS_TOKEN"),
  tiktokOpenId: envSetting("TIKTOK_OPEN_ID"),
  tiktokClientKey: envSetting("TIKTOK_CLIENT_KEY"),
  tiktokClientSecret: envSetting("TIKTOK_CLIENT_SECRET"),
  tiktokRedirectUri: envSetting("TIKTOK_REDIRECT_URI"),
  igRedirectUri: envSetting("IG_REDIRECT_URI"),
  igBusinessAccountId: envSetting("IG_BUSINESS_ACCOUNT_ID"),
  igAppId: envSetting("IG_APP_ID"),
  igAppSecret: envSetting("IG_APP_SECRET"),
  igAccessToken: envSetting("IG_ACCESS_TOKEN"),
  slackBotToken: envSetting("SLACK_BOT_TOKEN"),
  slackChannel: envSetting("SLACK_CHANNEL"),
  slackUserId: envSetting("SLACK_USER_ID"),
  enableSlackNotifications: envSetting("SLACK_BOT_TOKEN") ? true : false,
  defaultCaptions: createEmptyCaptions(),
};

export class SettingsStore extends EventEmitter {
  private settings: AppSettings;

  constructor() {
    super();
    this.settings = this.loadFromDisk() ?? defaultSettings;
  }

  getSettings(): AppSettings {
    return this.settings;
  }

  async update(patch: Partial<AppSettings>): Promise<AppSettings> {
    await syncSecretsToAws(patch);
    const sanitizedPatch = stripSecrets(patch);
    const next: AppSettings = {
      ...this.settings,
      ...sanitizedPatch,
      googleCredentialsPath: undefined,
      port: normalizeNumber(patch.port ?? this.settings.port, 4000),
      jobPollIntervalMs: normalizeNumber(
        patch.jobPollIntervalMs ?? this.settings.jobPollIntervalMs,
        5000,
      ),
      googleServiceAccount: normalizeServiceAccount(
        patch.googleServiceAccount ?? this.settings.googleServiceAccount,
      ),
      defaultCaptions: normalizeDefaultCaptions(
        patch.defaultCaptions,
        this.settings.defaultCaptions,
      ),
    };
    this.settings = next;
    await this.persist();
    this.emit("change", next);
    return next;
  }

  private loadFromDisk(): AppSettings | undefined {
    if (!existsSync(SETTINGS_PATH)) return undefined;
    try {
      const raw = readFileSync(SETTINGS_PATH, "utf-8");
      const content = JSON.parse(raw) as AppSettings;
      const sanitizedContent = stripSecrets(content);
      return {
        ...defaultSettings,
        ...sanitizedContent,
        googleCredentialsPath: undefined,
        googleServiceAccount: defaultSettings.googleServiceAccount,
        port: normalizeNumber(content.port ?? defaultSettings.port, 4000),
        jobPollIntervalMs: normalizeNumber(
          content.jobPollIntervalMs ?? defaultSettings.jobPollIntervalMs,
          5000,
        ),
        defaultCaptions: normalizeDefaultCaptions(
          content.defaultCaptions,
          defaultSettings.defaultCaptions,
        ),
      };
    } catch (error) {
      console.warn("Unable to parse settings.json, falling back to defaults.", error);
      return undefined;
    }
  }

  private async persist(): Promise<void> {
    await fs.mkdir(path.dirname(SETTINGS_PATH), { recursive: true });
    const rest = stripSecrets(this.settings);
    await fs.writeFile(
      SETTINGS_PATH,
      JSON.stringify(rest, null, 2),
      "utf-8",
    );
  }
}

function normalizeNumber(value: number | string | undefined, fallback: number): number {
  if (typeof value === "number" && !Number.isNaN(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return fallback;
}

function normalizeDefaultCaptions(
  value: string[] | DefaultCaptions | undefined,
  fallback: DefaultCaptions,
): DefaultCaptions {
  const source = Array.isArray(value) ? value : fallback;
  const normalized = createEmptyCaptions();
  for (let i = 0; i < CAPTION_SLOTS; i++) {
    const slot = source[i];
    normalized[i] = typeof slot === "string" ? slot.trim() : "";
  }
  return normalized;
}

export const settingsStore = new SettingsStore();
export const settingsFilePath = SETTINGS_PATH;

function stripSecrets(settings: Partial<AppSettings>): Partial<AppSettings> {
  const clone: Partial<AppSettings> = { ...settings };
  for (const key of SECRET_KEYS) {
    delete (clone as Record<string, unknown>)[key];
  }
  return clone;
}

const isResourceNotFoundError = (error: unknown): boolean =>
  Boolean(
    error &&
      typeof error === "object" &&
      "name" in error &&
      (error as { name?: string }).name === "ResourceNotFoundException",
  );

const parseExistingSecret = (secretString?: string): Record<string, unknown> => {
  if (!secretString) return {};
  try {
    const parsed = JSON.parse(secretString);
    return typeof parsed === "object" && parsed !== null ? parsed as Record<string, unknown> : {};
  } catch (error) {
    console.warn("Unable to parse existing secret from Secrets Manager, overwriting with new payload.");
    return {};
  }
};

const normalizeServiceAccountInput = (
  value: unknown,
): GoogleServiceAccount | undefined => {
  if (typeof value === "string") {
    return parseServiceAccountJson(value);
  }
  return normalizeServiceAccount(value);
};

const extractSecretUpdates = (patch: Partial<AppSettings>): Record<string, unknown> => {
  const updates: Record<string, unknown> = {};

  for (const key of SECRET_KEYS) {
    const value = (patch as Record<string, unknown>)[key];
    if (key === "googleServiceAccount") {
      const normalized = normalizeServiceAccountInput(value);
      if (normalized) updates[key] = normalized;
      continue;
    }

    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.length > 0) updates[key] = trimmed;
    }
  }

  return updates;
};

async function syncSecretsToAws(patch: Partial<AppSettings>): Promise<void> {
  const secretId = process.env.APP_SETTINGS_SECRET_ID;
  if (!secretId) return;

  const secretUpdates = extractSecretUpdates(patch);
  if (Object.keys(secretUpdates).length === 0) return;

  const existing = await readExistingSecret(secretId);
  const mergedPayload = { ...existing, ...secretUpdates };
  const secretString = JSON.stringify(mergedPayload);

  try {
    await secretsManagerClient.send(
      new PutSecretValueCommand({
        SecretId: secretId,
        SecretString: secretString,
      }),
    );
  } catch (error) {
    if (isResourceNotFoundError(error)) {
      await secretsManagerClient.send(
        new CreateSecretCommand({
          Name: secretId,
          SecretString: secretString,
        }),
      );
      return;
    }
    throw error;
  }
}

async function readExistingSecret(secretId: string): Promise<Record<string, unknown>> {
  try {
    const existing = await secretsManagerClient.send(
      new GetSecretValueCommand({ SecretId: secretId }),
    );
    return parseExistingSecret(existing.SecretString);
  } catch (error) {
    if (isResourceNotFoundError(error)) return {};
    throw error;
  }
}
