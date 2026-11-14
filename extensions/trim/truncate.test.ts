import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_MAX, limit, parseCommand, truncateText } from "./truncate.ts";

const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join("\n");

test("short text is returned unchanged", () => {
  assert.equal(truncateText("hello", 1000, "head"), "hello");
  assert.equal(truncateText("hello", 1000, "headtail"), "hello");
});

test("head mode keeps the start and reports omitted characters", () => {
  const text = lines(500);
  const out = truncateText(text, 300, "head");

  assert.ok(out.startsWith("line 1\nline 2\n"));
  assert.ok(!out.includes("line 500"));
  assert.match(out, /\[\.\.\. \d+ chars omitted; output limited to 300 chars/);
  assert.ok(out.length < 300 + 200);
});

test("head mode cuts on a line boundary", () => {
  const text = lines(500);
  const body = truncateText(text, 300, "head").split("\n[... ")[0].split("\n");

  // Every kept line must be an intact line of the original, including the last one.
  assert.deepEqual(body, text.split("\n").slice(0, body.length));
});

test("headtail mode keeps both ends", () => {
  const out = truncateText(lines(500), 400, "headtail");

  assert.ok(out.startsWith("line 1\n"));
  assert.ok(out.endsWith("line 500"));
  assert.match(out, /chars omitted/);
});

test("omitted count matches what was removed", () => {
  const text = lines(500);
  const out = truncateText(text, 400, "headtail");
  const omitted = Number(/\[\.\.\. (\d+) chars omitted/.exec(out)?.[1]);
  const [head, rest] = out.split(/\n\[\.\.\. .*? \.\.\.\]\n/s);

  assert.equal(head.length + omitted + rest.length, text.length);
});

test("text without newlines is still cut", () => {
  const out = truncateText("x".repeat(5000), 1000, "headtail");

  assert.ok(out.length < 1300);
  assert.match(out, /chars omitted/);
});

test("limit reads PI_TRIM_MAX_CHARS safely", () => {
  assert.equal(limit({}), DEFAULT_MAX);
  assert.equal(limit({ PI_TRIM_MAX_CHARS: "2500" }), 2500);
  assert.equal(limit({ PI_TRIM_MAX_CHARS: "0" }), 0);
  assert.equal(limit({ PI_TRIM_MAX_CHARS: "abc" }), DEFAULT_MAX);
  assert.equal(limit({ PI_TRIM_MAX_CHARS: "50" }), DEFAULT_MAX);
  assert.equal(limit({ PI_TRIM_MAX_CHARS: "12.5" }), DEFAULT_MAX);
});

test("parseCommand: no arguments shows status", () => {
  assert.deepEqual(parseCommand(""), { action: "status" });
  assert.deepEqual(parseCommand("   "), { action: "status" });
});

test("parseCommand: numbers set the limit and 0 or off disables", () => {
  assert.deepEqual(parseCommand("5000"), { action: "set", value: 5000 });
  assert.deepEqual(parseCommand(" 200 "), { action: "set", value: 200 });
  assert.deepEqual(parseCommand("0"), { action: "set", value: 0 });
  assert.deepEqual(parseCommand("OFF"), { action: "set", value: 0 });
});

test("parseCommand: reset clears the override", () => {
  assert.deepEqual(parseCommand("reset"), { action: "set", value: undefined });
});

test("parseCommand: rejects small, negative, fractional and unknown input", () => {
  for (const input of ["199", "1", "-5", "12.5", "5k", "on", "5000 3000"]) {
    assert.deepEqual(parseCommand(input), { action: "invalid" }, input);
  }
});
