import { promises as fs } from "fs";
import { Storage } from "@google-cloud/storage";
import { Asset, MediaType } from "../../shared/types";
import { paths, settingsStore } from "../config";
import type { AppSettings } from "../../shared/types";

const PHOTO_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"];
const REEL_EXTENSIONS = [".mp4", ".mov", ".m4v"];
const AUDIO_EXTENSIONS = [".mp3", ".wav", ".aac", ".m4a"];

export class StorageService {
  private storage?: Storage;
  private bucket?: string;

  constructor() {
    this.configure(settingsStore.getSettings());
    settingsStore.on("change", (next) => this.configure(next));
  }

  private configure(settings: AppSettings): void {
    this.bucket = settings.gcsBucket;
    const inlineCredentials =
      settings.googleServiceAccount?.client_email &&
      settings.googleServiceAccount?.private_key
        ? {
            client_email: settings.googleServiceAccount.client_email,
            private_key: settings.googleServiceAccount.private_key,
          }
        : undefined;

    if (settings.gcsBucket && (settings.gcpProjectId || settings.googleServiceAccount)) {
      this.storage = new Storage({
        projectId:
          settings.gcpProjectId ?? settings.googleServiceAccount?.project_id,
        credentials: inlineCredentials,
      });
    } else {
      this.storage = undefined;
    }
  }

  private isBucketEnabled(): boolean {
    return Boolean(this.storage && this.bucket);
  }

  hasBucket(): boolean {
    return this.isBucketEnabled();
  }

  async listAssets(mediaType?: MediaType): Promise<Asset[]> {
    if (this.isBucketEnabled()) {
      return this.listFromBucket(mediaType);
    }
    return this.listFromMock(mediaType);
  }

  async listAudio(prefix = "Audio/"): Promise<
    { id: string; name: string; publicUrl: string; contentType?: string }[]
  > {
    if (!this.isBucketEnabled()) return [];
    const bucket = this.storage!.bucket(this.bucket!);
    const [files] = await bucket.getFiles({ prefix });
    return files
      .filter((file) => AUDIO_EXTENSIONS.some((ext) => file.name.toLowerCase().endsWith(ext)))
      .map((file) => {
        const customTitle = file.metadata?.metadata?.title;
        const name =
          typeof customTitle === "string" && customTitle.trim().length > 0
            ? customTitle
            : file.name.replace(prefix, "");
        return {
          id: file.name,
          name,
          publicUrl: `https://storage.googleapis.com/${this.bucket}/${file.name}`,
          contentType: file.metadata.contentType,
        };
      });
  }

  async uploadBuffer(
    destinationPath: string,
    buffer: Buffer,
    contentType: string,
  ): Promise<string> {
    if (!this.storage || !this.bucket) {
      throw new Error("Cloud storage is not configured.");
    }

    const bucket = this.storage.bucket(this.bucket);
    const file = bucket.file(destinationPath);
    await file.save(buffer, {
      contentType,
      resumable: false,
      metadata: { cacheControl: "public, max-age=3600" },
    });
    await file.makePublic();
    return `https://storage.googleapis.com/${this.bucket}/${destinationPath}`;
  }

  async uploadBufferToBucketOnly(
    destinationPath: string,
    buffer: Buffer,
    contentType: string,
  ): Promise<string> {
    if (!this.storage || !this.bucket) {
      throw new Error("Cloud storage bucket is not configured.");
    }
    const bucket = this.storage.bucket(this.bucket);
    const file = bucket.file(destinationPath);
    await file.save(buffer, {
      contentType,
      resumable: false,
      metadata: { cacheControl: "public, max-age=3600" },
    });
    await file.makePublic();
    return `https://storage.googleapis.com/${this.bucket}/${destinationPath}`;
  }

  async getAssetById(id: string): Promise<Asset | undefined> {
    if (this.isBucketEnabled()) {
      const direct = await this.getAssetFromBucket(id);
      if (direct) return direct;
      const assets = await this.listFromBucket();
      return assets.find((asset) => asset.id === id);
    }
    const assets = await this.listFromMock();
    return assets.find((asset) => asset.id === id);
  }

  async downloadAsset(asset: Asset): Promise<Buffer | null> {
    if (this.isBucketEnabled()) {
      try {
        const bucket = this.storage!.bucket(this.bucket!);
        const [data] = await bucket.file(asset.id).download();
        return data;
      } catch (error) {
        console.warn("Failed to download asset from bucket", error);
      }
    }

    try {
      const response = await fetch(asset.publicUrl);
      if (!response.ok) {
        return null;
      }
      const arrayBuffer = await response.arrayBuffer();
      return Buffer.from(arrayBuffer);
    } catch (error) {
      console.warn("Failed to download asset via HTTP", error);
      return null;
    }
  }

  private async listFromBucket(mediaType?: MediaType): Promise<Asset[]> {
    if (!this.storage || !this.bucket) return [];
    const bucket = this.storage.bucket(this.bucket);
    const [files] = await bucket.getFiles();
    const assets: Asset[] = [];

    for (const file of files) {
      const type = inferMediaType(file.name);
      if (!type) continue;
      if (mediaType && type !== mediaType) continue;
      const customName = file.metadata?.metadata?.title;
      const name =
        typeof customName === "string" && customName.trim().length > 0
          ? customName
          : baseName(file.name);
      assets.push({
        id: file.name,
        name,
        mediaType: type,
        contentType: file.metadata.contentType ?? "application/octet-stream",
        publicUrl: `https://storage.googleapis.com/${this.bucket}/${file.name}`,
        size: Number(file.metadata.size ?? 0),
        updatedAt: file.metadata.updated ?? new Date().toISOString(),
      });
    }

    return assets;
  }

  private async getAssetFromBucket(id: string): Promise<Asset | undefined> {
    if (!this.storage || !this.bucket) return undefined;
    try {
      const bucket = this.storage.bucket(this.bucket);
      const file = bucket.file(id);
      const [exists] = await file.exists();
      if (!exists) return undefined;
      const [metadata] = await file.getMetadata();
      const mediaType = inferMediaType(id);
      if (!mediaType) return undefined;
      const customName = metadata.metadata?.title;
      const name =
        typeof customName === "string" && customName.trim().length > 0
          ? customName
          : baseName(metadata.name ?? id);
      return {
        id,
        name,
        mediaType,
        contentType: metadata.contentType ?? "application/octet-stream",
        publicUrl: `https://storage.googleapis.com/${this.bucket}/${id}`,
        size: Number(metadata.size ?? 0),
        updatedAt: metadata.updated ?? new Date().toISOString(),
      };
    } catch (error) {
      console.warn(`Failed to fetch metadata for ${id}`, error);
      return undefined;
    }
  }

  private async listFromMock(mediaType?: MediaType): Promise<Asset[]> {
    try {
      const text = await fs.readFile(paths.mockAssetsFile, "utf-8");
      const payload = JSON.parse(text) as { assets: Asset[] };
      return mediaType
        ? payload.assets.filter((asset) => asset.mediaType === mediaType)
        : payload.assets;
    } catch (error) {
      console.warn(
        "Unable to read mock assets file. Returning an empty list.",
        error,
      );
      return [];
    }
  }
}

function inferMediaType(name: string): MediaType | null {
  const lower = name.toLowerCase();
  if (PHOTO_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    return "photo";
  }
  if (REEL_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    return "reel";
  }
  return null;
}

function baseName(name: string): string {
  const parts = name.split("/");
  return parts[parts.length - 1] ?? name;
}
