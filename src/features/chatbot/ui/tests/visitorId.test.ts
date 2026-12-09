import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { getVisitorId, VISITOR_ID_KEY } from "../visitorId";

describe("getVisitorId", () => {
  beforeEach(() => localStorage.clear());

  it("creates a contract-valid chat_visitor_id once and reuses it", () => {
    const first = getVisitorId();
    assert.match(first, /^[A-Za-z0-9_-]{16,128}$/);
    assert.equal(localStorage.getItem(VISITOR_ID_KEY), first);
    assert.equal(VISITOR_ID_KEY, "chat_visitor_id");
    assert.equal(getVisitorId(), first);
  });

  it("replaces a stored value the server would reject", () => {
    localStorage.setItem(VISITOR_ID_KEY, "bad id!");
    assert.match(getVisitorId(), /^[A-Za-z0-9_-]{16,128}$/);
  });
});
