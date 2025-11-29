declare module "heic-convert" {
  interface ConvertOptions {
    buffer: Buffer;
    format: "PNG" | "JPEG";
    quality?: number;
  }

  export default function heicConvert(
    options: ConvertOptions,
  ): Promise<ArrayBuffer | Buffer>;
}

