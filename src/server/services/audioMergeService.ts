import { randomBytes } from "crypto";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { spawn } from "child_process";
import { Asset } from "../../shared/types";
import { StorageService } from "./storageService";

export interface AudioTrack {
  id: string;
  name: string;
  publicUrl: string;
  contentType?: string;
}

export class AudioMergeService {
  constructor(private readonly storage: StorageService) {}

  async listAudioTracks(): Promise<AudioTrack[]> {
    return this.storage.listAudio("Audio/");
  }

  async mergeAndUpload(
    video: Asset,
    audio: AudioTrack,
    targetPrefix = "Edited/",
  ): Promise<string> {
    await this.ensureFfmpeg();
    const videoBuffer = await this.storage.downloadAsset(video);
    if (!videoBuffer) {
      throw new Error("Failed to download video for merging.");
    }
    const audioBuffer = await this.downloadAudio(audio.publicUrl);
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "merge-"));
    const videoPath = path.join(tempDir, "input-video");
    const audioPath = path.join(tempDir, "input-audio");
    const outputPath = path.join(tempDir, "output.mp4");

    await fs.writeFile(videoPath, videoBuffer);
    await fs.writeFile(audioPath, audioBuffer);

    await this.runFfmpeg(videoPath, audioPath, outputPath);

    const mergedBuffer = await fs.readFile(outputPath);
    const fileName = `${targetPrefix}${path.basename(video.id, path.extname(video.id))}-merged-${Date.now()}.mp4`;
    const publicUrl = await this.storage.uploadBuffer(
      fileName,
      mergedBuffer,
      "video/mp4",
    );

    await fs.rm(tempDir, { recursive: true, force: true });
    return publicUrl;
  }

  private async downloadAudio(url: string): Promise<Buffer> {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to download audio track from ${url}`);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    return buffer;
  }

  private async ensureFfmpeg(): Promise<void> {
    try {
      await this.runCommand("ffmpeg", ["-version"]);
    } catch {
      throw new Error("ffmpeg is required for audio merges. Please install ffmpeg on the server.");
    }
  }

  private async runFfmpeg(videoPath: string, audioPath: string, outputPath: string): Promise<void> {
    // Replace audio track with provided audio, keep video, trim to shortest.
    const args = ["-i", videoPath, "-i", audioPath, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-shortest", outputPath, "-y"];
    await this.runCommand("ffmpeg", args);
  }

  private runCommand(cmd: string, args: string[]): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = spawn(cmd, args, { stdio: "ignore" });
      child.on("error", reject);
      child.on("exit", (code) => {
        if (code === 0) resolve();
        else reject(new Error(`${cmd} exited with code ${code}`));
      });
    });
  }
}
