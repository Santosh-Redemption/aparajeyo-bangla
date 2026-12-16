// S10: who a guest reviewer is, without storing who they are.
import { expect, test } from "vitest";
import { authorTag, clientIp, reviewerHash } from "../../reviewer";

const SECRET = "ab".repeat(32);
const OTHER_SECRET = "cd".repeat(32);
const TOKEN = "device-token-0123456789";

test("c1 the same token gives the same hash, whatever the IP", () => {
  expect(reviewerHash(SECRET, { token: TOKEN, ip: "203.0.113.1" }))
    .toBe(reviewerHash(SECRET, { token: TOKEN, ip: "198.51.100.7" }));
});

test("c2 different tokens on one IP are different reviewers", () => {
  expect(reviewerHash(SECRET, { token: TOKEN, ip: "203.0.113.1" }))
    .not.toBe(reviewerHash(SECRET, { token: `${TOKEN}x`, ip: "203.0.113.1" }));
});

test("c3 without a token the IP identifies the reviewer", () => {
  expect(reviewerHash(SECRET, { ip: "203.0.113.1" })).toBe(reviewerHash(SECRET, { ip: "203.0.113.1" }));
  expect(reviewerHash(SECRET, { ip: "203.0.113.1" })).not.toBe(reviewerHash(SECRET, { ip: "203.0.113.2" }));
});

test("c4 a token that spells an IP is not that IP", () => {
  expect(reviewerHash(SECRET, { token: "203.0.113.1-padding", ip: null }))
    .not.toBe(reviewerHash(SECRET, { ip: "203.0.113.1-padding" }));
});

test("c5 the hash is keyed and reveals neither the token nor the IP", () => {
  const hash = reviewerHash(SECRET, { token: TOKEN, ip: "203.0.113.1" });

  expect(hash).toMatch(/^[0-9a-f]{64}$/);
  expect(hash).not.toBe(reviewerHash(OTHER_SECRET, { token: TOKEN, ip: "203.0.113.1" }));
});

const headers = (init: Record<string, string>) => new Headers(init);

test("c6 by default the socket address is used and forwarding headers are ignored", () => {
  expect(clientIp(headers({ "x-forwarded-for": "6.6.6.6" }), "203.0.113.1", null)).toBe("203.0.113.1");
});

test("c7 a configured proxy header is used, taking its last (proxy-added) entry", () => {
  const forwarded = headers({ "x-forwarded-for": "6.6.6.6, 198.51.100.7 " });

  expect(clientIp(forwarded, "10.0.0.1", "x-forwarded-for")).toBe("198.51.100.7");
  expect(clientIp(headers({ "cf-connecting-ip": "198.51.100.9" }), "10.0.0.1", "cf-connecting-ip"))
    .toBe("198.51.100.9");
});

test("c8 a configured header that is missing falls back to the socket address", () => {
  expect(clientIp(headers({}), "10.0.0.1", "x-forwarded-for")).toBe("10.0.0.1");
  expect(clientIp(headers({}), null, null)).toBeNull();
});

test("c9 an author tag is keyed, and depends on the post as well as on the author", () => {
  const [post, other] = ["c0de7001-0000-4000-8000-000000000001", "c0de7001-0000-4000-8000-000000000002"];
  const tag = authorTag(SECRET, post, "author-hash");

  expect(tag).toMatch(/^[0-9A-F]{4}$/);
  expect(authorTag(SECRET, post, "author-hash")).toBe(tag);
  expect(authorTag(SECRET, other, "author-hash")).not.toBe(tag);
  expect(authorTag(SECRET, post, "another-hash")).not.toBe(tag);
  expect(authorTag(OTHER_SECRET, post, "author-hash")).not.toBe(tag);
});
