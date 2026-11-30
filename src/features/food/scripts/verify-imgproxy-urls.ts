// Checks URLs with the API's own signer (Guide §10 Slice 4.7).
//   bun scripts/verify-imgproxy-urls.ts <urls.txt     one URL a line
// Reads IMGPROXY_BASE_URL, IMGPROXY_KEY, IMGPROXY_SALT and S3_BUCKET. Prints
// {"checked": n, "refused": [url, ...]}.
import { createImgproxySigner } from "../api/imgproxy";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`verify-imgproxy-urls: ${name} is not set`);
    process.exit(2);
  }
  return value;
}

const signer = createImgproxySigner({
  baseUrl: required("IMGPROXY_BASE_URL"),
  keyHex: required("IMGPROXY_KEY"),
  saltHex: required("IMGPROXY_SALT"),
  // Required, not defaulted: the bucket must be the one the running API signs for.
  bucket: required("S3_BUCKET"),
});

const urls = (await Bun.stdin.text()).split(/\r?\n/).filter(Boolean);
console.log(JSON.stringify({ checked: urls.length, refused: urls.filter((url) => !signer.verify(url)) }));
