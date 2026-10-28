export const SAFE = ["read", "grep", "find", "ls"];

export const PROMPTS = {
  plan: `PLAN MODE: Read-only. Investigate and produce a concise,
actionable implementation plan with verification steps.
Keep each revised plan self-contained so it can be executed
in a fresh session. Do not edit files. Wait for /apply.`,

  chat: `CHAT MODE: Read-only coding chat. Discuss code naturally.
When suggesting changes, show minimal, source-grounded diffs
or snippets marked "Not applied". Never edit files.
Wait for /apply.`,

  apply: `APPLY MODE: Implement only the latest agreed changes.
If unclear or stale, ask before editing. Avoid unrelated
changes. Verify and summarize the result.`,
} as const;
