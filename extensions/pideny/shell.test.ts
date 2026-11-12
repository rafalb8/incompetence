import assert from "node:assert/strict";
import { test } from "node:test";
import { shellCommands } from "./shell.ts";

test("splits pipelines and lists", () => {
  const r = shellCommands("a && b | c; d");
  assert.deepEqual(r.commands, ["a", "b", "c", "d"]);
  assert.equal(r.uncertain, false);
});

test("unwraps env and timeout prefixes", () => {
  const r = shellCommands("env X=1 timeout 5 git log");
  assert.deepEqual(r.commands, ["git log"]);
});

test("normalizes the command basename", () => {
  assert.deepEqual(shellCommands("/usr/bin/git status").commands, ["git status"]);
});

test("quoted separators do not split", () => {
  const r = shellCommands('echo "a;b"');
  assert.deepEqual(r.commands, ["echo a;b"]);
  assert.equal(r.uncertain, false);
});

test("marks substitutions, redirects and background jobs uncertain", () => {
  for (const input of [
    "echo $(rm x)",
    "echo `rm x`",
    "echo hi > out.txt",
    "cat < f",
    "sleep 1 & echo done",
    'echo "$HOME"',
    "echo 'unterminated",
  ]) {
    assert.equal(shellCommands(input).uncertain, true, input);
  }
});

test("harmless redirections are not uncertain", () => {
  for (const input of [
    "ls 2>&1",
    "git log 2>/dev/null | head",
    "cmd &>/dev/null",
    "cmd >/dev/null 2>&1",
    "cmd >> /dev/null",
  ]) {
    assert.equal(shellCommands(input).uncertain, false, input);
  }
});

test("real redirections stay uncertain", () => {
  for (const input of ["ls 2>&1 > out", "echo hi >out.txt", "cmd 2> err.log"]) {
    assert.equal(shellCommands(input).uncertain, true, input);
  }
});

test("redirections are stripped from the recognized command", () => {
  assert.deepEqual(shellCommands("git log 2>&1 | head").commands, ["git log", "head"]);
});
