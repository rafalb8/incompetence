import type { Memory, Scope } from "./store.ts";

/**
 * Parses a memory file. Lines that are not `- [g-12345678] fact` for this scope,
 * or that repeat an ID, are skipped and summarized in `skipped`. They are not
 * dropped from disk; callers must refuse to rewrite a file that has any.
 */
export function parseMemory(
  data: string,
  scope: Scope,
  path: string,
): { entries: Memory[]; skipped?: string } {
  const prefix = scope === "global" ? "g-" : "p-";
  const entries: Memory[] = [];
  const ids = new Set<string>();
  let count = 0;
  let first = 0;

  for (const [i, line] of data.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;

    const match = /^- \[([gp]-[a-f\d]{8})\] (.+)$/.exec(line);

    if (!match || !match[1].startsWith(prefix) || ids.has(match[1])) {
      if (!count) first = i + 1;
      count++;
      continue;
    }

    ids.add(match[1]);
    entries.push({ id: match[1], text: match[2], scope });
  }

  if (!count) return { entries };

  return {
    entries,
    skipped:
      `${scope}: ignored ${count} line(s) in ${path} (first at line ${first}); ` +
      `expected '- [${prefix}12345678] fact', no headings or comments, unique IDs. ` +
      "Fix the file before saving or forgetting.",
  };
}
