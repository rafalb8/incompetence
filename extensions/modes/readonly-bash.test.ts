import assert from "node:assert/strict";
import { test } from "node:test";
import { bashDenial } from "./readonly-bash.ts";

test("allows read-only inspection commands", () => {
  for (const command of [
    "git status",
    "git diff | head",
    "git log --oneline -5 2>&1",
    "git show HEAD:README.md",
    "cat package.json | wc -l",
    "ls -la extensions",
    "tail -n 20 log.txt",
  ]) {
    assert.equal(bashDenial(command), undefined, command);
  }
});

test("denies mutating or unlisted commands", () => {
  for (const command of [
    "git commit -m x",
    "git branch -D x",
    "git -c core.pager=sh log",
    "git diff --output=out.patch",
    "rm file",
    "cat a | tee b",
    "cat a | sh",
    "find . -delete",
    "sed -i s/a/b/ f",
  ]) {
    assert.notEqual(bashDenial(command), undefined, command);
  }
});

test("denies syntax the parser cannot classify", () => {
  for (const command of [
    "git diff > out.txt",
    "echo $(rm x)",
    "ls `rm x`",
    "ls & rm x",
    "",
  ]) {
    assert.notEqual(bashDenial(command), undefined, command);
  }
});

test("denies following a file forever", () => {
  assert.notEqual(bashDenial("tail -f log"), undefined);
  assert.notEqual(bashDenial("tail --follow log"), undefined);
});
