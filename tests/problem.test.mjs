import assert from "node:assert/strict";
import { test } from "node:test";
import { EMPTY, reduce } from "../frontend/components/session/state.ts";
import { ApiError, countdown, fileSize, kindOf, problemFrom, problemOf } from "../frontend/lib/problem.ts";

const play = (events, from = EMPTY) => events.reduce(reduce, from);
const failed = (code, more = {}) => ({ type: "error", code, message: "x", retryable: true, ...more });

test("our own errors keep their code, and other answers get a plain one", () => {
  const own = { code: "rate_limited", message: "Slow down.", retryable: true, retry_after: 7 };
  assert.deepEqual(problemFrom(429, { error: own }), own);
  assert.equal(problemFrom(429, null, "9").retry_after, 9);
  assert.equal(problemFrom(429, null, null).retry_after, 20);
  for (const [status, code] of [[413, "too_big"], [500, "server_error"], [502, "server_error"], [504, "timeout"], [418, "client"]]) {
    assert.equal(problemFrom(status, "<html>").code, code);
  }
});

test("each kind of failure has its pop-up", () => {
  const kinds = { credits_exhausted: "credits", rate_limited: "rate", timeout: "timeout", not_configured: "setup", voice_failed: "voice", llm_failed: "broke", unreachable: "broke", unreadable: "plain" };
  for (const [code, kind] of Object.entries(kinds)) assert.equal(kindOf({ code, message: "", retryable: false }), kind);
  assert.equal(problemOf(new ApiError({ code: "timeout", message: "m", retryable: true })).code, "timeout");
  assert.equal(problemOf("odd").message, "Something went wrong.");
});

test("sizes and countdowns read well", () => {
  assert.deepEqual([18.2 * 1024 ** 2, 1.8 * 1024 ** 3, 900 * 1024].map(fileSize), ["18 MB", "1.8 GB", "900 KB"]);
  assert.deepEqual([20, 5, 75].map(countdown), ["0:20", "0:05", "1:15"]);
});

test("the voice stays marked as down until he is heard again", () => {
  const down = play([failed("voice_failed")]);
  assert.equal(down.voiceDown, true);
  const next = play([{ type: "transcript", text: "typed", final: true, seconds: 0, typed: true }, { type: "speech.start", turn: 2, kind: "probe" }, { type: "speech.end", turn: 2, interrupted: true, seconds: 0 }], down);
  assert.deepEqual([next.voiceDown, next.error], [true, null]);
  assert.equal(play([{ type: "speech.end", turn: 3, interrupted: false, seconds: 2 }], next).voiceDown, false);
});

test("a poll keeps the same research problem, and clears it once it is solved", () => {
  const session = (error) => ({ type: "session", session: { stage: "research", error } });
  const error = { code: "credits_exhausted", message: "x", retryable: true };
  const first = play([session(error)]);
  assert.equal(first.error.from, "session");
  assert.equal(play([session({ ...error }), { type: "speech.start", turn: 1, kind: "probe" }], first).error, first.error);
  assert.equal(play([session(null)], first).error, null);
  const voice = play([failed("llm_failed"), session(null)]);
  assert.equal(voice.error.code, "llm_failed");
});
