import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answerParts } from "../AnswerText";

/** Numbers as <n>, joiners as ~, so spacing is easy to read. */
const show = (text: string, known: number[], streaming = false) =>
  answerParts(text, new Set(known), streaming).map((p) => (typeof p === "string" ? p.replaceAll("\u2060", "~") : `<${p.n}>`)).join("");

describe("answerParts", () => {
  it("puts a number after the sentence mark, joined to it", () => {
    assert.equal(show("যেতে পারেন [1]। সকালে খোলে।", [1]), "যেতে পারেন।~<1> সকালে খোলে।");
    assert.equal(show("Go early [1].", [1]), "Go early.~<1>");
    assert.equal(show("It rained [1][2], then stopped [1] [2].", [1, 2]), "It rained,~<1>~<2> then stopped.~<1>~<2>");
  });
  it("leaves a number without a source as the writer typed it", () => {
    assert.equal(show("Try [1] or [9].", [1]), "Try~<1> or [9].");
    assert.equal(show("Both [1][9].", [1]), "Both <1>[9].");
  });
  it("holds back a marker that is still arriving", () => {
    assert.equal(show("Go early [", [1], true), "Go early");
    assert.equal(show("Go early [1", [1], true), "Go early");
    assert.equal(show("Go early [1", [1]), "Go early [1");
  });
});
