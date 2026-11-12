import assert from "node:assert/strict";
import { test } from "node:test";
import { parseThinking, parseToken, resolveModel } from "./models.ts";

const models = [
  { provider: "local", id: "qwen-coder", name: "Qwen Coder" },
  { provider: "local", id: "qwen-chat", name: "Qwen Chat" },
  { provider: "cloud", id: "big", name: "Big Model" },
] as any[];

test("parseToken keeps ids containing colons", () => {
  assert.deepEqual(parseToken("qwen/x:exacto"), { query: "qwen/x:exacto", level: undefined });
});

test("parseToken splits a trailing thinking level", () => {
  assert.deepEqual(parseToken("qwen/x:exacto:high"), { query: "qwen/x:exacto", level: "high" });
  assert.deepEqual(parseToken("big:LOW"), { query: "big", level: "low" });
});

test("parseThinking accepts only known levels", () => {
  assert.equal(parseThinking("medium"), "medium");
  assert.equal(parseThinking("bogus"), undefined);
});

test("resolveModel prefers exact matches", () => {
  assert.equal(resolveModel("local/qwen-coder", models).id, "qwen-coder");
  assert.equal(resolveModel("big", models).id, "big");
});

test("resolveModel accepts a unique fuzzy match", () => {
  assert.equal(resolveModel("coder", models).id, "qwen-coder");
});

test("resolveModel rejects ambiguous and unknown queries", () => {
  assert.throws(() => resolveModel("qwen", models), /Ambiguous/);
  assert.throws(() => resolveModel("nothing", models), /Unknown model/);
});
