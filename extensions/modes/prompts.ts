export const SAFE = ["read", "grep", "find", "ls"];

export const PLAN_SECTION = "plan";

export const PROMPTS = {
  plan: `PLAN MODE: Read-only; edits are blocked. Investigate, then end
every turn with the current full plan: numbered steps, exact paths
and symbols, verification commands. /apply executes the newest plan
in a fresh session; keep it minimal and self-contained.
bash allows only git status/diff/log/show, cat, head, tail, wc, ls.`,

  chat: `CHAT MODE: Read-only coding chat. Discuss code naturally.
When suggesting changes, show minimal, source-grounded diffs
or snippets marked "Not applied". Never edit files.
bash allows only git status/diff/log/show, cat, head, tail, wc, ls.
Wait for /apply.`,

  apply: `APPLY MODE: Implement only the latest agreed changes.
If unclear or stale, ask before editing. Avoid unrelated
changes. Summarize the result.`,
} as const;
