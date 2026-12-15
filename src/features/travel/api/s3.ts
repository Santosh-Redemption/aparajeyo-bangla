import { createHash, createHmac } from "node:crypto";
import { validateS3Key } from "./imgproxy";

const S3_BUCKET_REGEX = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

export interface GarageS3Config {
  readonly endpoint: string;
  readonly region: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly fetch?: typeof fetch;
  readonly now?: () => Date;
}

export interface GarageS3Client {
  putObject(key: string, body: Uint8Array, contentType: string): Promise<void>;
  headObject(key: string): Promise<boolean>;
}

function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

function formatAmzDate(date: Date): { readonly amzDate: string; readonly dateStamp: string } {
  const iso = date.toISOString();
  // Convert YYYY-MM-DDTHH:mm:ss.sssZ -> YYYYMMDDTHHMMSSZ
  const amzDate = iso.replace(/[:-]|\.\d{3}/g, "");
  return {
    amzDate,
    dateStamp: amzDate.slice(0, 8),
  };
}

function validateEndpoint(raw: string): { readonly originWithPath: string; readonly host: string; readonly basePath: string } {
  const trimmed = raw.trim();
  const parsed = URL.parse(trimmed);
  if (parsed === null || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
    throw new Error("Garage S3 endpoint must be a valid http: or https: URL");
  }
  if (parsed.search !== "" || parsed.hash !== "") {
    throw new Error("Garage S3 endpoint must not include query or hash");
  }
  const basePath = parsed.pathname.replace(/\/+$/, "");
  return {
    originWithPath: `${parsed.origin}${basePath}`,
    host: parsed.host,
    basePath,
  };
}

function validateBucket(bucket: string): string {
  if (!S3_BUCKET_REGEX.test(bucket) || bucket.includes("..")) {
    throw new Error("Garage S3 bucket must be a valid S3 bucket name");
  }
  return bucket;
}

function requireNonEmpty(label: string, value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error(`Garage S3 ${label} must be non-empty`);
  }
  return trimmed;
}

/**
 * Creates a zero-dependency AWS Signature V4 client targeting Garage S3
 * path-style endpoints (`PUT` and `HEAD` over `fetch` + `node:crypto`).
 */
export function createGarageS3Client(config: GarageS3Config): GarageS3Client {
  const endpoint = validateEndpoint(config.endpoint);
  const region = requireNonEmpty("region", config.region);
  const bucket = validateBucket(config.bucket);
  const accessKeyId = requireNonEmpty("accessKeyId", config.accessKeyId);
  const secretAccessKey = requireNonEmpty("secretAccessKey", config.secretAccessKey);
  const fetchFn = config.fetch ?? fetch;
  const nowFn = config.now ?? (() => new Date());

  function buildSignedHeaders(
    method: "PUT" | "HEAD",
    safeKey: string,
    payloadHash: string,
    contentType?: string,
  ): { readonly url: string; readonly headers: Record<string, string> } {
    const encodedSegments = safeKey.split("/").map(encodeURIComponent).join("/");
    const canonicalUri = `${endpoint.basePath}/${encodeURIComponent(bucket)}/${encodedSegments}`;
    const url = `${endpoint.originWithPath}/${encodeURIComponent(bucket)}/${encodedSegments}`;

    const { amzDate, dateStamp } = formatAmzDate(nowFn());
    const headerEntries: [string, string][] = [
      ["host", endpoint.host],
      ["x-amz-content-sha256", payloadHash],
      ["x-amz-date", amzDate],
    ];
    if (contentType !== undefined) {
      headerEntries.push(["content-type", contentType]);
    }
    headerEntries.sort(([a], [b]) => a.localeCompare(b));

    const canonicalHeaders = headerEntries.map(([k, v]) => `${k}:${v.trim()}\n`).join("");
    const signedHeaders = headerEntries.map(([k]) => k).join(";");

    const canonicalRequest = [
      method,
      canonicalUri,
      "",
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join("\n");

    const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join("\n");

    const kDate = hmacSha256(Buffer.from(`AWS4${secretAccessKey}`, "utf8"), dateStamp);
    const kRegion = hmacSha256(kDate, region);
    const kService = hmacSha256(kRegion, "s3");
    const kSigning = hmacSha256(kService, "aws4_request");
    const signature = hmacSha256(kSigning, stringToSign).toString("hex");

    const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const requestHeaders: Record<string, string> = {
      "x-amz-date": amzDate,
      "x-amz-content-sha256": payloadHash,
      Authorization: authorization,
    };
    if (contentType !== undefined) {
      requestHeaders["content-type"] = contentType;
    }

    return { url, headers: requestHeaders };
  }

  return {
    async putObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
      const safeKey = validateS3Key(key);
      const normalizedContentType = requireNonEmpty("contentType", contentType);
      const payload = new Uint8Array(body);
      const payloadHash = sha256Hex(payload);
      const { url, headers } = buildSignedHeaders(
        "PUT",
        safeKey,
        payloadHash,
        normalizedContentType,
      );

      const response = await fetchFn(url, {
        method: "PUT",
        headers,
        body: payload,
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => "");
        throw new Error(
          `Garage S3 PUT failed for ${safeKey} (HTTP ${response.status}): ${errorText.slice(0, 200)}`,
        );
      }
    },

    async headObject(key: string): Promise<boolean> {
      const safeKey = validateS3Key(key);
      const payloadHash = sha256Hex("");
      const { url, headers } = buildSignedHeaders("HEAD", safeKey, payloadHash);

      const response = await fetchFn(url, {
        method: "HEAD",
        headers,
      });

      if (response.status === 200) {
        return true;
      }
      if (response.status === 404) {
        return false;
      }
      throw new Error(`Garage S3 HEAD failed for ${safeKey} (HTTP ${response.status})`);
    },
  };
}
