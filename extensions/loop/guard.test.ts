import assert from "node:assert/strict";
import { test } from "node:test";
import { createGuard, DEFAULT_MAX, limit, stable } from "./guard.ts";

const call = { command: "npm test" };

test("allows repeats below the limit and blocks the Nth identical call", () => {
  const guard = createGuard();

  assert.equal(guard.check("bash", call, 3), undefined);
  assert.equal(guard.check("bash", call, 3), undefined);
  assert.match(guard.check("bash", call, 3) ?? "", /already made 2 times/);
});

test("different arguments or tools are not repeats", () => {
  const guard = createGuard();

  for (let i = 0; i < 10; i++) {
    assert.equal(guard.check("read", { path: `f${i}.ts` }, 3), undefined);
  }

  assert.equal(guard.check("read", { path: "a" }, 3), undefined);
  assert.equal(guard.check("grep", { path: "a" }, 3), undefined);
});

test("argument order does not matter", () => {
  const guard = createGuard();

  guard.check("read", { path: "a", offset: 1 }, 3);
  guard.check("read", { offset: 1, path: "a" }, 3);

  assert.notEqual(guard.check("read", { path: "a", offset: 1 }, 3), undefined);
});

test("an edit or write resets the history", () => {
  const guard = createGuard();

  guard.check("bash", call, 3);
  guard.check("bash", call, 3);
  assert.equal(guard.check("edit", { path: "a" }, 3), undefined);
  assert.equal(guard.check("bash", call, 3), undefined);
  assert.equal(guard.check("bash", call, 3), undefined);
});

test("repeats interleaved with other calls inside the window still count", () => {
  const guard = createGuard();

  guard.check("read", { path: "a" }, 3);
  guard.check("grep", { pattern: "x" }, 3);
  guard.check("read", { path: "a" }, 3);
  guard.check("grep", { pattern: "y" }, 3);

  assert.notEqual(guard.check("read", { path: "a" }, 3), undefined);
});

test("old calls fall out of the window", () => {
  const guard = createGuard();

  guard.check("read", { path: "a" }, 3);
  guard.check("read", { path: "a" }, 3);

  for (let i = 0; i < 8; i++) guard.check("read", { path: `x${i}` }, 3);

  assert.equal(guard.check("read", { path: "a" }, 3), undefined);
});

test("escalates to a stop message after repeated blocks", () => {
  const guard = createGuard();

  guard.check("bash", call, 2);

  assert.match(guard.check("bash", call, 2) ?? "", /^Blocked: /);
  assert.match(guard.check("bash", call, 2) ?? "", /^Blocked: /);
  assert.match(guard.check("bash", call, 2) ?? "", /Stop and tell the user/);
});

test("reset clears history and strikes", () => {
  const guard = createGuard();

  guard.check("bash", call, 2);
  assert.notEqual(guard.check("bash", call, 2), undefined);
  guard.reset();
  assert.equal(guard.check("bash", call, 2), undefined);
});

test("a limit of 0 disables the guard", () => {
  const guard = createGuard();

  for (let i = 0; i < 10; i++) assert.equal(guard.check("bash", call, 0), undefined);
});

test("stable serializes nested values deterministically", () => {
  assert.equal(stable({ b: [1, { d: 1, c: 2 }], a: null }), stable({ a: null, b: [1, { c: 2, d: 1 }] }));
  assert.equal(stable(undefined), "null");
});

test("limit reads PI_LOOP_MAX safely", () => {
  assert.equal(limit({}), DEFAULT_MAX);
  assert.equal(limit({ PI_LOOP_MAX: "5" }), 5);
  assert.equal(limit({ PI_LOOP_MAX: "0" }), 0);
  assert.equal(limit({ PI_LOOP_MAX: "1" }), DEFAULT_MAX);
  assert.equal(limit({ PI_LOOP_MAX: "abc" }), DEFAULT_MAX);
});
