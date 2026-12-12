import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { SignedImgproxyUrlSchema } from "../../../contract/schemas";
import {
  ALLOWED_IMGPROXY_WIDTHS,
  createImgproxySigner,
  InvalidImgproxyConfigError,
  InvalidS3KeyError,
  UnsupportedWidthError,
  type ImgproxyConfig,
  type ImgproxySigner,
} from "../../imgproxy";

const VectorSchema = z.object({
  note: z.string().min(1),
  key_hex: z.string().min(1),
  salt_hex: z.string().min(1),
  base_url: z.string().min(1),
  bucket: z.string().min(1),
  s3_key: z.string().min(1),
  width: z.union([z.literal(320), z.literal(1280)]),
  expected_path: z.string().min(1),
  expected_signature: z.string().min(1),
  expected_url: z.string().min(1),
});

const VECTORS_PATH = fileURLToPath(
  new URL("../../../testdata/imgproxy_vectors.json", import.meta.url),
);
const VECTORS = z.array(VectorSchema).min(1).parse(JSON.parse(readFileSync(VECTORS_PATH, "utf8")));

const BASE_CONFIG: ImgproxyConfig = {
  baseUrl: VECTORS[0]!.base_url,
  keyHex: VECTORS[0]!.key_hex,
  saltHex: VECTORS[0]!.salt_hex,
  bucket: VECTORS[0]!.bucket,
};

function callSignWithRuntimeWidth(signer: ImgproxySigner, s3Key: string, width: unknown): unknown {
  return Reflect.apply(signer.sign, signer, [s3Key, width]);
}

describe("imgproxy HMAC-SHA256 signer (golden vectors & photo pairs)", () => {
  it("exports strictly the two allowed widths [320, 1280]", () => {
    assert.deepEqual([...ALLOWED_IMGPROXY_WIDTHS], [320, 1280]);
  });

  for (const vector of VECTORS) {
    it(`matches golden vector byte-for-byte (${vector.width}px: ${vector.s3_key})`, () => {
      const signer = createImgproxySigner({
        baseUrl: vector.base_url,
        keyHex: vector.key_hex,
        saltHex: vector.salt_hex,
        bucket: vector.bucket,
      });

      const signed = signer.sign(vector.s3_key, vector.width);
      assert.equal(signed, vector.expected_url);
      assert.equal(signed, `${vector.base_url}/${vector.expected_signature}${vector.expected_path}`);
      assert.equal(signer.verifySignature(signed), true);
    });
  }

  it("normalizes trailing slashes on baseUrl identically to canonical URLs", () => {
    const vector = VECTORS[0]!;
    const signer = createImgproxySigner({
      ...BASE_CONFIG,
      baseUrl: `${vector.base_url}///`,
    });
    assert.equal(signer.sign(vector.s3_key, vector.width), vector.expected_url);
  });

  it("signPhotoPair produces SignedImgproxyUrlSchema-compliant 320px and 1280px URLs", () => {
    const signer = createImgproxySigner(BASE_CONFIG);
    const key = VECTORS[0]!.s3_key;
    const pair = signer.signPhotoPair(key);

    assert.equal(pair.thumb_url, VECTORS[0]!.expected_url);
    assert.equal(pair.url, VECTORS[1]!.expected_url);
    assert.equal(SignedImgproxyUrlSchema.safeParse(pair.thumb_url).success, true);
    assert.equal(SignedImgproxyUrlSchema.safeParse(pair.url).success, true);
    assert.equal(signer.verifySignature(pair.thumb_url), true);
    assert.equal(signer.verifySignature(pair.url), true);
  });
});

describe("imgproxy verifySignature tamper resistance", () => {
  it("rejects tampered signature, tampered width, tampered key, wrong host, wrong bucket, and wrong secret", () => {
    const vector = VECTORS[0]!;
    const signer = createImgproxySigner(BASE_CONFIG);
    const url = vector.expected_url;
    const sig = vector.expected_signature;
    const flippedSig = `${sig.startsWith("A") ? "B" : "A"}${sig.slice(1)}`;

    const otherKeySigner = createImgproxySigner({
      ...BASE_CONFIG,
      keyHex: "ff".repeat(32),
    });

    assert.equal(signer.verifySignature(url), true);
    assert.equal(signer.verifySignature(url.replace(sig, flippedSig)), false);
    assert.equal(signer.verifySignature(url.replace("rs:fit:320:0", "rs:fit:640:0")), false);
    assert.equal(signer.verifySignature(url.replace("rs:fit:320:0", "rs:fit:1280:0")), false);
    assert.equal(signer.verifySignature(url.replace("a1b2c3d4.webp", "tampered.webp")), false);
    assert.equal(
      signer.verifySignature(url.replace(vector.base_url, "https://evil.example.test")),
      false,
    );
    assert.equal(
      signer.verifySignature(url.replace("s3://travel-media/", "s3://other-bucket/")),
      false,
    );
    assert.equal(signer.verifySignature(url.replace(`/${sig}`, "")), false);
    assert.equal(signer.verifySignature("https://img.example.test/not-signed.webp"), false);
    assert.equal(otherKeySigner.verifySignature(url), false);
  });
});

describe("imgproxy fail-fast config validation", () => {
  const badConfigs: { label: string; patch: Partial<ImgproxyConfig> }[] = [
    { label: "empty keyHex", patch: { keyHex: "" } },
    { label: "odd-length keyHex", patch: { keyHex: "abc".repeat(11) } },
    { label: "non-hex keyHex", patch: { keyHex: "zz".repeat(32) } },
    { label: "short keyHex (< 16 bytes)", patch: { keyHex: "01".repeat(15) } },
    { label: "empty saltHex", patch: { saltHex: "" } },
    { label: "odd-length saltHex", patch: { saltHex: "123".repeat(11) } },
    { label: "non-hex saltHex", patch: { saltHex: "gg".repeat(32) } },
    { label: "short saltHex (< 16 bytes)", patch: { saltHex: "02".repeat(8) } },
    { label: "invalid baseUrl", patch: { baseUrl: "not-a-url" } },
    { label: "ftp baseUrl", patch: { baseUrl: "ftp://img.example.test" } },
    { label: "baseUrl with query", patch: { baseUrl: "https://img.example.test?a=1" } },
    { label: "baseUrl with hash", patch: { baseUrl: "https://img.example.test#frag" } },
    { label: "empty bucket", patch: { bucket: "" } },
    { label: "uppercase bucket", patch: { bucket: "Travel-Media" } },
    { label: "bucket with slash", patch: { bucket: "travel/media" } },
    { label: "bucket with double dot", patch: { bucket: "travel..media" } },
  ];

  for (const { label, patch } of badConfigs) {
    it(`throws InvalidImgproxyConfigError for ${label}`, () => {
      assert.throws(
        () => createImgproxySigner({ ...BASE_CONFIG, ...patch }),
        InvalidImgproxyConfigError,
      );
    });
  }
});

describe("imgproxy runtime width & hostile s3Key rejection", () => {
  const signer = createImgproxySigner(BASE_CONFIG);
  const validKey = VECTORS[0]!.s3_key;

  for (const badWidth of [640, 0, -1, 321, 1920, Number.NaN, "320"]) {
    it(`throws UnsupportedWidthError for runtime width ${String(badWidth)}`, () => {
      assert.throws(
        () => callSignWithRuntimeWidth(signer, validKey, badWidth),
        UnsupportedWidthError,
      );
    });
  }

  const hostileKeys: { label: string; key: string }[] = [
    { label: "empty string", key: "" },
    { label: "leading slash", key: "/photos/travel/a.webp" },
    { label: "trailing slash", key: "photos/travel/" },
    { label: "empty segment (//)", key: "photos//travel/a.webp" },
    { label: "parent traversal (..)", key: "photos/travel/../../etc/passwd" },
    { label: "dot segment (.)", key: "photos/./travel/a.webp" },
    { label: "backslash", key: "photos\\travel\\a.webp" },
    { label: "query string (?)", key: "photos/travel/a.webp?foo=bar" },
    { label: "fragment (#)", key: "photos/travel/a.webp#frag" },
    { label: "percent encoding (%)", key: "photos/travel/%2e%2e/a.webp" },
    { label: "whitespace", key: "photos/travel/my photo.webp" },
    { label: "null byte", key: "photos/travel/a.webp\u0000.jpg" },
    { label: "s3:// prefix inside key", key: "s3://travel-media/photos/travel/a.webp" },
  ];

  for (const { label, key } of hostileKeys) {
    it(`throws InvalidS3KeyError for hostile s3Key (${label})`, () => {
      assert.throws(() => signer.sign(key, 320), InvalidS3KeyError);
    });
  }
});
