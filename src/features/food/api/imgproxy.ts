import crypto from "node:crypto";

const SIGNABLE_WIDTHS: ReadonlySet<number> = new Set([320, 1280]);

export class UnsupportedWidthError extends Error {
  constructor(width: number) {
    super(`imgproxy width ${width} is not signable; use one of ${[...SIGNABLE_WIDTHS].join(", ")}`);
    this.name = "UnsupportedWidthError";
  }
}

interface ImgproxyConfig {
  baseUrl: string;
  /** Hex-encoded. */
  keyHex: string;
  /** Hex-encoded. */
  saltHex: string;
  bucket: string;
}

export interface ImgproxySigner {
  sign(s3Key: string, width: number): string;
}

export interface ImgproxyVerifier {
  /** Whether `sign` produces exactly this URL: this host, a signable width and a matching signature. */
  verify(url: string): boolean;
}

/** HMAC-SHA256 signed imgproxy v4 URLs backed by Garage S3 (Guide Appendix D.1, Rule R4). */
export function createImgproxySigner(config: ImgproxyConfig): ImgproxySigner & ImgproxyVerifier {
  const baseUrl = config.baseUrl.replace(/\/+$/, "");
  const key = Buffer.from(config.keyHex, "hex");
  const salt = Buffer.from(config.saltHex, "hex");
  const { bucket } = config;

  function sign(s3Key: string, width: number): string {
    if (!SIGNABLE_WIDTHS.has(width)) throw new UnsupportedWidthError(width);
    const processingPath = `/rs:fit:${width}:0/plain/s3://${bucket}/${s3Key}`;
    const signature = crypto.createHmac("sha256", key).update(salt).update(processingPath).digest("base64url");
    return `${baseUrl}/${signature}${processingPath}`;
  }

  // The width and object that a signable URL names, whatever its signature says.
  const signedPath = /\/rs:fit:(\d+):0\/plain\/s3:\/\/[^/]+\/(.+)$/;

  return {
    sign,
    verify(url) {
      const [, width, s3Key] = signedPath.exec(url) ?? [];
      if (!s3Key || !SIGNABLE_WIDTHS.has(Number(width))) return false;
      const expected = Buffer.from(sign(s3Key, Number(width)));
      const given = Buffer.from(url);
      return given.length === expected.length && crypto.timingSafeEqual(given, expected);
    },
  };
}
