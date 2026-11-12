import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMemory } from "./format.ts";

const file = "/tmp/memory.md";

test("parses valid lines and ignores blank ones", () => {
  const r = parseMemory("- [g-0123abcd] prefer tabs\n\n- [g-4567ef01] use pnpm\n", "global", file);

  assert.deepEqual(r.entries, [
    { id: "g-0123abcd", text: "prefer tabs", scope: "global" },
    { id: "g-4567ef01", text: "use pnpm", scope: "global" },
  ]);
  assert.equal(r.skipped, undefined);
});

test("skips headings, comments and free text but keeps good lines", () => {
  const r = parseMemory(
    "# Notes\n- [g-0123abcd] keep me\n<!-- c -->\nplain text\n",
    "global",
    file,
  );

  assert.equal(r.entries.length, 1);
  assert.match(r.skipped ?? "", /ignored 3 line\(s\)/);
  assert.match(r.skipped ?? "", /first at line 1/);
});

test("skips entries with the wrong scope prefix", () => {
  const r = parseMemory("- [p-0123abcd] project fact\n", "global", file);

  assert.equal(r.entries.length, 0);
  assert.match(r.skipped ?? "", /ignored 1 line\(s\)/);
});

test("skips repeated IDs after the first", () => {
  const r = parseMemory("- [p-0123abcd] one\n- [p-0123abcd] two\n", "project", file);

  assert.deepEqual(
    r.entries.map((m) => m.text),
    ["one"],
  );
  assert.match(r.skipped ?? "", /ignored 1 line\(s\) in .* \(first at line 2\)/);
});

test("rejects malformed IDs", () => {
  const r = parseMemory("- [g-XYZ] bad\n- [g-0123ABCD] uppercase\n", "global", file);

  assert.equal(r.entries.length, 0);
  assert.match(r.skipped ?? "", /ignored 2 line\(s\)/);
});

test("empty input yields no entries and no warning", () => {
  assert.deepEqual(parseMemory("", "global", file), { entries: [] });
});
