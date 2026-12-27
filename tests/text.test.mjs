// Run: node --test tests/
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS, parseSettings, rebalance } from "../frontend/lib/settings.ts";
import { clock, count, parseMarkdown, spoken, splitSources, splitTerms, splitTopic } from "../frontend/lib/text.ts";

test("the first sentence is the topic and the rest is the goal", () => {
  assert.deepEqual(splitTopic("Why the Roman Empire fell. We covered it in class, but I can’t explain it."), {
    topic: "Why the Roman Empire fell", goal: "We covered it in class, but I can’t explain it.",
  });
  assert.equal(splitTopic("Um, I want to learn about  tides").topic, "Tides");
  assert.equal(splitTopic("why is the sky blue?").topic, "Why is the sky blue?");
  assert.deepEqual(splitTopic("Node.js streams"), { topic: "Node.js streams", goal: undefined });
  const long = splitTopic("word ".repeat(200));
  assert.ok(long.topic.length <= 120 && long.goal.length <= 500);
  assert.equal(splitTopic("  ").topic, "");
});

test("weights always add up to 100", () => {
  let w = DEFAULTS.weights;
  for (const [part, value] of [["accuracy", 50], ["plain", 0], ["followups", 50], ["completeness", 13], ["accuracy", 0], ["plain", 99]]) {
    w = rebalance(w, part, value);
    assert.equal(Object.values(w).reduce((a, b) => a + b), 100, JSON.stringify(w));
    assert.ok(Object.values(w).every((v) => v >= 0 && v <= 50));
  }
  assert.equal(rebalance(DEFAULTS.weights, "accuracy", 38).accuracy, 38);
});

test("broken settings fall back to the defaults", () => {
  assert.deepEqual(parseSettings(null), DEFAULTS);
  assert.deepEqual(parseSettings("not json"), DEFAULTS);
  assert.deepEqual(parseSettings('{"strictness":"cruel","weights":{"accuracy":90},"voice":"x","pace":9}'), DEFAULTS);
  assert.equal(parseSettings('{"strictness":"hard","captions":false}').captions, false);
});

test("markdown blocks", () => {
  const blocks = parseMarkdown("---\na: b\n---\n# T\n\nOne\ntwo [1]\n\n- a\n- b\n  more\n\n1. x\n2. y\n\n`a = b`\n\n```\nc\n\nd\n```\n> **Try:** it\n");
  assert.deepEqual(blocks.map((b) => b.type), ["h1", "p", "ul", "ol", "pre", "pre", "quote"]);
  assert.equal(blocks[1].text, "One two [1]");
  assert.deepEqual(blocks[2].items, ["a", "b more"]);
  assert.equal(blocks[5].text, "c\n\nd");
  assert.equal(spoken({ type: "p", text: "See [[learning-rate]] and **this**.[1] [Link](https://a.b)" }), "See learning rate and this. Link");
});

test("sources are read back from a note", () => {
  const { body, sources } = splitSources("Hi\n\n## Sources\n\n1. [A (b)](https://a.b/c) · MDN\n2. notes.pdf · Your upload · 18 pages\n");
  assert.equal(body, "Hi");
  assert.deepEqual(sources, [
    { title: "A (b)", url: "https://a.b/c", detail: "MDN" },
    { title: "notes.pdf", url: "", detail: "Your upload · 18 pages" },
  ]);
});

test("terms and small formats", () => {
  assert.deepEqual(splitTerms("The Loss of glossy loss.", ["loss"]), ["The ", "Loss", " of glossy ", "loss", "."]);
  assert.deepEqual(splitTerms("a+b", ["a+b"]), ["", "a+b", ""]);
  assert.equal(clock(92.4), "1:32");
  assert.equal(count(2, "gap", true), "two gaps");
  assert.equal(count(1, "minute"), "1 minute");
});
