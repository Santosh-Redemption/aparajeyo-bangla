import crypto from "node:crypto";

/**
 * Only two output widths are signable (320px thumbnail, 1280px gallery) to
 * prevent resize-DoS cache amplification (Travel Contract §4.3 / Rule R4).
 */
export const ALLOWED_IMGPROXY_WIDTHS = [320, 1280] as const;

export type TravelImageWidth = (typeof ALLOWED_IMGPROXY_WIDTHS)[number];

export interface ImgproxyConfig {
  /** Public imgproxy base URL (http:// or https://, no query or hash). */
  baseUrl: string;
  /** Hex-encoded HMAC key (even length, minimum 16 bytes / 32 hex chars). */
  keyHex: string;
  /** Hex-encoded HMAC salt (even length, minimum 16 bytes / 32 hex chars). */
  saltHex: string;
  /** Garage S3 bucket name (e.g. "travel-media"). */
  bucket: string;
}

export interface SignedPhotoPair {
  /** HMAC-signed imgproxy URL (~320px thumbnail). */
  thumb_url: string;
  /** HMAC-signed imgproxy URL (~1280px full gallery image). */
  url: string;
}

export interface ImgproxySigner {
  /** Signs a Garage S3 object key at an allowed width (320 or 1280). */
  sign(s3Key: string, width: TravelImageWidth): string;
  /** Signs both the 320px thumbnail and 1280px full URL for a Travel photo. */
  signPhotoPair(s3Key: string): SignedPhotoPair;
  /** Constant-time verification that `signedUrl` was produced by this signer. */
  verifySignature(signedUrl: string): boolean;
}

export class InvalidImgproxyConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidImgproxyConfigError";
  }
}

export class UnsupportedWidthError extends Error {
  constructor(width: unknown) {
    super(
      `imgproxy width ${String(width)} is not signable; allowed widths are ${ALLOWED_IMGPROXY_WIDTHS.join(", ")}`,
    );
    this.name = "UnsupportedWidthError";
  }
}

export class InvalidS3KeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidS3KeyError";
  }
}

const HEX_REGEX = /^[0-9a-fA-F]+$/;
const MIN_HEX_LENGTH = 32; // 16 bytes minimum entropy
const S3_BUCKET_REGEX = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const SAFE_S3_KEY_REGEX = /^[A-Za-z0-9._/-]+$/;
const SIGNED_SUFFIX_REGEX = /^\/[A-Za-z0-9_-]+\/rs:fit:(\d+):0\/plain\/s3:\/\/([^/]+)\/(.+)$/;

function isAllowedWidth(value: unknown): value is TravelImageWidth {
  return value === 320 || value === 1280;
}

function validateBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  const parsed = URL.parse(trimmed);
  if (parsed === null) {
    throw new InvalidImgproxyConfigError("imgproxy baseUrl must be a valid URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new InvalidImgproxyConfigError("imgproxy baseUrl must use http: or https:");
  }
  if (parsed.search !== "" || parsed.hash !== "") {
    throw new InvalidImgproxyConfigError("imgproxy baseUrl must not include query or hash");
  }
  const normalizedPath = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${normalizedPath}`;
}

function parseHexSecret(label: string, value: string): Buffer {
  if (typeof value !== "string" || value.length === 0) {
    throw new InvalidImgproxyConfigError(`imgproxy ${label} must be a non-empty hex string`);
  }
  if (value.length % 2 !== 0) {
    throw new InvalidImgproxyConfigError(`imgproxy ${label} must have even hex length`);
  }
  if (!HEX_REGEX.test(value)) {
    throw new InvalidImgproxyConfigError(`imgproxy ${label} must contain only hex characters`);
  }
  if (value.length < MIN_HEX_LENGTH) {
    throw new InvalidImgproxyConfigError(
      `imgproxy ${label} must be at least ${MIN_HEX_LENGTH} hex chars (16 bytes)`,
    );
  }
  return Buffer.from(value, "hex");
}

function validateBucket(bucket: string): string {
  if (
    typeof bucket !== "string" ||
    !S3_BUCKET_REGEX.test(bucket) ||
    bucket.includes("..")
  ) {
    throw new InvalidImgproxyConfigError(
      "imgproxy bucket must be a valid S3 bucket name (lowercase alphanumeric, dots, hyphens)",
    );
  }
  return bucket;
}

/** Validates that `s3Key` is a safe relative Garage S3 object key without traversal. */
export function validateS3Key(s3Key: string): string {
  if (typeof s3Key !== "string" || s3Key.length === 0) {
    throw new InvalidS3KeyError("s3Key must be a non-empty string");
  }
  if (s3Key.startsWith("/") || s3Key.endsWith("/")) {
    throw new InvalidS3KeyError("s3Key must be a relative key without leading or trailing slashes");
  }
  if (s3Key.includes("//")) {
    throw new InvalidS3KeyError("s3Key must not contain empty path segments");
  }
  if (!SAFE_S3_KEY_REGEX.test(s3Key)) {
    throw new InvalidS3KeyError(
      "s3Key contains forbidden characters (allowed: alphanumeric, '.', '_', '-', '/')",
    );
  }
  const segments = s3Key.split("/");
  if (segments.some((seg) => seg === "." || seg === "..")) {
    throw new InvalidS3KeyError("s3Key must not contain '.' or '..' path traversal segments");
  }
  return s3Key;
}

/**
 * Creates a fail-fast HMAC-SHA256 signer/verifier for imgproxy v3/v4 URLs
 * backed by Garage S3 (`s3://<bucket>/<s3Key>`).
 */
export function createImgproxySigner(config: ImgproxyConfig): ImgproxySigner {
  const baseUrl = validateBaseUrl(config.baseUrl);
  const key = parseHexSecret("keyHex", config.keyHex);
  const salt = parseHexSecret("saltHex", config.saltHex);
  const bucket = validateBucket(config.bucket);

  function sign(s3Key: string, width: TravelImageWidth): string {
    if (!isAllowedWidth(width)) {
      throw new UnsupportedWidthError(width);
    }
    const safeKey = validateS3Key(s3Key);
    const processingPath = `/rs:fit:${width}:0/plain/s3://${bucket}/${safeKey}`;
    const signature = crypto
      .createHmac("sha256", key)
      .update(Buffer.concat([salt, Buffer.from(processingPath, "utf8")]))
      .digest("base64url");
    return `${baseUrl}/${signature}${processingPath}`;
  }

  function signPhotoPair(s3Key: string): SignedPhotoPair {
    return {
      thumb_url: sign(s3Key, 320),
      url: sign(s3Key, 1280),
    };
  }

  function verifySignature(signedUrl: string): boolean {
    if (!signedUrl.startsWith(`${baseUrl}/`)) {
      return false;
    }
    const suffix = signedUrl.slice(baseUrl.length);
    const match = SIGNED_SUFFIX_REGEX.exec(suffix);
    if (match === null) {
      return false;
    }
    const widthRaw = match[1];
    const urlBucket = match[2];
    const s3Key = match[3];
    if (widthRaw === undefined || urlBucket !== bucket || s3Key === undefined) {
      return false;
    }
    const parsedWidth = Number(widthRaw);
    if (!isAllowedWidth(parsedWidth)) {
      return false;
    }
    let expectedUrl: string;
    try {
      expectedUrl = sign(s3Key, parsedWidth);
    } catch {
      return false;
    }
    const expectedBuf = Buffer.from(expectedUrl, "utf8");
    const givenBuf = Buffer.from(signedUrl, "utf8");
    return givenBuf.length === expectedBuf.length && crypto.timingSafeEqual(givenBuf, expectedBuf);
  }

  return {
    sign,
    signPhotoPair,
    verifySignature,
  };
}
