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

test("sees the script inside sh -c and eval", () => {
  assert.deepEqual(shellCommands('sh -c "rm x"').commands, ["sh -c rm x", "rm x"]);
  assert.ok(shellCommands("bash -lc 'git push; rm x'").commands.includes("rm x"));
  assert.ok(shellCommands('eval "rm x"').commands.includes("rm x"));
  assert.ok(shellCommands(`bash -c 'sh -c "rm x"'`).commands.includes("rm x"));
});

test("an uncertain embedded script makes the whole command uncertain", () => {
  assert.equal(shellCommands("bash -c 'echo $(rm x)'").uncertain, true);
  assert.equal(shellCommands("bash -c 'git status'").uncertain, false);
});

test("a shell without -c is not unwrapped", () => {
  assert.deepEqual(shellCommands("bash script.sh").commands, ["bash script.sh"]);
});

test("unwraps sudo, doas, nohup and exec", () => {
  assert.deepEqual(shellCommands("sudo -u root rm x").commands, ["rm x"]);
  assert.deepEqual(shellCommands("doas -- rm x").commands, ["rm x"]);
  assert.deepEqual(shellCommands("nohup rm x").commands, ["rm x"]);
  assert.deepEqual(shellCommands("exec -- rm x").commands, ["rm x"]);
});

test("unwraps xargs and its options", () => {
  assert.deepEqual(shellCommands("git ls-files | xargs rm").commands, ["git ls-files", "rm"]);
  assert.deepEqual(shellCommands("xargs -n 1 -P 4 rm -f").commands, ["rm -f"]);
  assert.deepEqual(shellCommands("xargs").commands, ["xargs"]);
});

test("redirections are stripped from the recognized command", () => {
  assert.deepEqual(shellCommands("git log 2>&1 | head").commands, ["git log", "head"]);
});
