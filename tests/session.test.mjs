// Run: node --test tests/
import assert from "node:assert/strict";
import { test } from "node:test";
import { EMPTY, reduce } from "../frontend/components/session/state.ts";
import { clusterColors, layout, reviseIn, BOX } from "../frontend/lib/graph.ts";
import { lastQuestion } from "../frontend/lib/text.ts";

const play = (events, from = EMPTY) => events.reduce(reduce, from);
const say = (turn, text) => [{ type: "speech.start", turn, kind: "probe" }, { type: "speech.text", turn, text }];
const heard = (text, final = true) => ({ type: "transcript", text, final, seconds: 1 });

test("a caption grows in place and disappears when nothing was said", () => {
  assert.deepEqual(play([heard("it", false), heard("it hides", false), heard("it hides it")]).messages.map((m) => m.text), ["it hides it"]);
  assert.equal(play([heard("um", false), heard("", true)]).messages.length, 0);
});

test("an answer that goes on after a pause stays one message", () => {
  const { messages } = play([heard("it hides"), { ...heard("it hides it because", false), resumed: true }, { ...heard("It hides it because of the key."), resumed: true }]);
  assert.deepEqual(messages.map((m) => [m.text, m.final]), [["It hides it because of the key.", true]]);
});

test("terms mark the answer they came from and the reply to it", () => {
  const point = { type: "starting_point", solid: [], fuzzy: [], unheard: [], terms: ["gradient"], goal_clear: true };
  const [answer, reply, second] = play([heard("the gradient"), point, ...say(2, "What is a gradient?"), ...say(3, "And?")]).messages;
  assert.deepEqual([answer.terms, reply.toUnpack, reply.goalClear, second.toUnpack], [["gradient"], 1, true, 0]);
});

test("a card is graded in place, and its lines are not repeated", () => {
  const question = { id: "q1", kind: "tf", prompt: "Is it?", options: ["True", "False"] };
  const graded = { type: "graded", id: "q1", chosen: [0], correct: [0], ok: true, headline: "Right", feedback: "Yes." };
  const { messages } = play([{ type: "question", question, n: 1, of: 8 }, ...say(1, "Is it?"), graded, ...say(2, "Right. Yes.")]);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].graded.ok, true);
});

test("a late poll cannot move the stage back", () => {
  const state = play([{ type: "stage", stage: "grill" }, { type: "stage", stage: "brief" }]);
  assert.equal(state.stage, "grill");
});

test("a reload restores the lines, and a reconnect does not double them", () => {
  const lines = [{ role: "feynman", phase: "pretest", text: "A?" }, { role: "learner", phase: "recall", text: "B" }];
  const ready = { type: "ready", stage: "grill", phase: "recall", lines };
  const once = play([ready]);
  assert.deepEqual(once.messages.map((m) => m.role), ["feynman", "mark", "learner"]);
  assert.equal(play([ready], once).messages.length, 3);
});

test("the graph is the same every time, stays in its box and keeps notes apart", () => {
  const node = (slug, cluster) => ({ slug, title: slug, cluster, mastery: "learning", next_review: "", score: 1, path: "", stub: false });
  const nodes = Array.from({ length: 14 }, (_, i) => node(`n${i}`, i < 9 ? "Big" : "Small"));
  const links = nodes.slice(1, 9).map((n) => ({ source: "n0", target: n.slug }));
  const places = layout(nodes, links);
  assert.deepEqual([...places], [...layout(nodes, links)]);
  const all = [...places.values()];
  assert.ok(all.every((p) => p.x > BOX.x && p.x < BOX.x + BOX.width && p.y > BOX.y && p.y < BOX.y + BOX.height));
  const gaps = all.flatMap((a, i) => all.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y)));
  assert.ok(Math.min(...gaps) > 32, `closest notes are ${Math.min(...gaps)} apart`);
  assert.equal([...clusterColors(nodes).keys()][0], "Big");
  assert.equal(layout([node("one", "A")], []).size, 1);
  assert.equal(layout([], []).size, 0);
});

test("review dates and the big question read naturally", () => {
  const today = new Date(2026, 11, 27);
  assert.deepEqual(["2026-12-27", "2026-12-28", "2027-01-03", "2026-12-01", ""].map((d) => reviseIn(d, today)),
    ["Revise today", "Revise tomorrow", "Revise in 7 days", "Revision is due", ""]);
  assert.equal(lastQuestion("Good start. What is a wave?"), "What is a wave?");
  assert.equal(lastQuestion("One more: why not jump?"), "Why not jump?");
});
