import { describe, expect, test } from "vitest";
import vectors from "../../../testdata/imgproxy_vectors.json";
import { createImgproxySigner, UnsupportedWidthError } from "../../imgproxy";

const signerFor = (v: (typeof vectors)[number]) =>
  createImgproxySigner({ baseUrl: v.base_url, keyHex: v.key_hex, saltHex: v.salt_hex, bucket: v.bucket });

describe("imgproxy signer", () => {
  test.each(vectors)("c1 matches the golden vector at width $width ($s3_key)", (v) => {
    expect(signerFor(v).sign(v.s3_key, v.width)).toBe(v.expected_url);
  });

  test("c2 refuses a width outside the whitelist", () => {
    const v = vectors[0]!;

    expect(() => signerFor(v).sign(v.s3_key, 640)).toThrow(UnsupportedWidthError);
  });

  test.each(vectors)("c3 verifies the golden vector at width $width ($s3_key)", (v) => {
    expect(signerFor(v).verify(v.expected_url)).toBe(true);
  });

  test("c4 refuses a URL that it would not sign", () => {
    const v = vectors[0]!;
    const url = v.expected_url;
    const [, signature] = url.slice(v.base_url.length).split("/");
    const flipped = `${signature!.startsWith("A") ? "B" : "A"}${signature!.slice(1)}`;
    const refused = {
      "another signature": url.replace(signature!, flipped),
      "another width": url.replace("rs:fit:320:0", "rs:fit:1280:0"),
      "another object": url.replace(".jpg", ".png"),
      "another host": url.replace(v.base_url, "https://evil.example.test"),
      "no signature": url.replace(`/${signature}`, ""),
      "not an imgproxy URL": "https://img.example.test/photo.jpg",
    };

    const accepted = Object.entries(refused).filter(([, candidate]) => signerFor(v).verify(candidate));

    expect(accepted).toEqual([]);
  });
});
