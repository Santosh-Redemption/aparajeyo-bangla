import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { deflateSync } from "node:zlib";
import { TRAVEL_ROOT } from "../../../scripts/migrate";
import { createImgproxySigner } from "../../imgproxy";
import { createGarageS3Client } from "../../s3";

const IMGPROXY_TEST_URL =
  process.env.IMGPROXY_TEST_URL ?? "http://127.0.0.1:58080";
const GARAGE_TEST_S3_URL =
  process.env.GARAGE_TEST_S3_URL ?? "http://127.0.0.1:53900";

const TEST_IMGPROXY_KEY_HEX =
  "0101010101010101010101010101010101010101010101010101010101010101";
const TEST_IMGPROXY_SALT_HEX =
  "0202020202020202020202020202020202020202020202020202020202020202";
const TEST_S3_BUCKET = "travel-media";
const TEST_S3_REGION = "garage";
const TEST_S3_ACCESS_KEY_ID = "GK0102030405060708090a0b0c";
const TEST_S3_SECRET_KEY =
  "1112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f30";

function buildCrc32Table(): Uint32Array {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let crc = i;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    table[i] = crc >>> 0;
  }
  return table;
}

const CRC32_TABLE = buildCrc32Table();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    const idx = (crc ^ byte) & 0xff;
    crc = (CRC32_TABLE[idx] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Buffer {
  const typeBytes = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBytes, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBuf, typeBytes, data, crcBuf]);
}

function createSolidPng(width: number, height: number): Uint8Array {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = 1 + width * 4;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < width; x += 1) {
      const px = rowStart + 1 + x * 4;
      raw[px] = 124;
      raw[px + 1] = 58;
      raw[px + 2] = 237;
      raw[px + 3] = 255;
    }
  }

  const compressed = deflateSync(raw);
  return Buffer.concat([
    signature,
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", compressed),
    makePngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function assertWebpMagic(bytes: Uint8Array): void {
  assert.ok(bytes.length > 12, `Expected non-trivial WebP body, got ${bytes.length} bytes`);
  const riff = Buffer.from(bytes.subarray(0, 4)).toString("ascii");
  const webp = Buffer.from(bytes.subarray(8, 12)).toString("ascii");
  assert.equal(riff, "RIFF", `Expected RIFF header, got ${riff}`);
  assert.equal(webp, "WEBP", `Expected WEBP header, got ${webp}`);
}

describe("Live Garage S3 + imgproxy container integration", () => {
  it("uploads a PNG to Garage S3 and serves signed 320px/1280px WebP images while rejecting tampering", async () => {
    const s3 = createGarageS3Client({
      endpoint: GARAGE_TEST_S3_URL,
      region: TEST_S3_REGION,
      bucket: TEST_S3_BUCKET,
      accessKeyId: TEST_S3_ACCESS_KEY_ID,
      secretAccessKey: TEST_S3_SECRET_KEY,
    });

    const signer = createImgproxySigner({
      baseUrl: IMGPROXY_TEST_URL,
      keyHex: TEST_IMGPROXY_KEY_HEX,
      saltHex: TEST_IMGPROXY_SALT_HEX,
      bucket: TEST_S3_BUCKET,
    });

    const objectKey = "places/test-lalbagh/hero.png";
    const pngBytes = createSolidPng(16, 16);

    await s3.putObject(objectKey, pngBytes, "image/png");
    assert.equal(await s3.headObject(objectKey), true);
    assert.equal(await s3.headObject("places/test-lalbagh/missing.png"), false);

    // 1. Fetch signed 320px and 1280px WebP variants from live imgproxy
    const { thumb_url: thumbUrl, url: fullUrl } = signer.signPhotoPair(objectKey);

    for (const signedUrl of [thumbUrl, fullUrl]) {
      const response = await fetch(signedUrl, {
        headers: { Accept: "image/webp" },
      });
      assert.equal(
        response.status,
        200,
        `Expected 200 from live imgproxy for ${signedUrl}`,
      );
      assert.equal(response.headers.get("content-type"), "image/webp");
      const responseBytes = new Uint8Array(await response.arrayBuffer());
      assertWebpMagic(responseBytes);
    }

    // 2. Tampered signature byte -> 403
    const parsedThumb = new URL(thumbUrl);
    const segments = parsedThumb.pathname.split("/");
    const signature = segments[1] ?? "";
    const flipped = `${signature.startsWith("A") ? "B" : "A"}${signature.slice(1)}`;
    parsedThumb.pathname = ["", flipped, ...segments.slice(2)].join("/");
    const tamperedRes = await fetch(parsedThumb.toString(), {
      headers: { Accept: "image/webp" },
    });
    assert.equal(tamperedRes.status, 403);

    // 3. Unsigned /unsafe path -> 403
    const unsafeRes = await fetch(
      `${IMGPROXY_TEST_URL}/unsafe/rs:fit:320:0/plain/s3://${TEST_S3_BUCKET}/${objectKey}`,
      { headers: { Accept: "image/webp" } },
    );
    assert.equal(unsafeRes.status, 403);

    // 4. Disallowed S3 bucket even with valid signature -> 403 or 404
    const foreignSigner = createImgproxySigner({
      baseUrl: IMGPROXY_TEST_URL,
      keyHex: TEST_IMGPROXY_KEY_HEX,
      saltHex: TEST_IMGPROXY_SALT_HEX,
      bucket: "other-bucket",
    });
    const foreignRes = await fetch(foreignSigner.sign("secret.png", 320), {
      headers: { Accept: "image/webp" },
    });
    assert.ok(
      foreignRes.status === 403 || foreignRes.status === 404,
      `Expected 403 or 404 for disallowed bucket, got ${foreignRes.status}`,
    );

    // 5. Verify docker-compose.media.test.yml binds all ports strictly to 127.0.0.1
    const composeSource = readFileSync(
      join(TRAVEL_ROOT, "docker-compose.media.test.yml"),
      "utf8",
    );
    assert.equal(composeSource.includes("127.0.0.1:53900:3900"), true);
    assert.equal(composeSource.includes("127.0.0.1:53903:3903"), true);
    assert.equal(composeSource.includes("127.0.0.1:58080:8080"), true);
    assert.equal(composeSource.includes("image: dxflrs/garage:v1.0.1"), true);
    assert.equal(composeSource.includes("image: darthsim/imgproxy:v3.27.2"), true);
  });
});
