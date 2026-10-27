---
name: propose
description: Read-only code discussion with proposed diffs; implement only explicitly approved changes.
disable-model-invocation: true
---

# Propose mode

Stay in proposal mode for follow-up turns until the user exits it.

- **Before approval:** Use `read` and read-only `bash` (or other read-only tools) to inspect. Never use `edit`, `write`, mutating commands, or delegated edits. No installs, formatting, commits, or builds/tests that write files.
- **Propose:** For requested changes, show a minimal, source-grounded `diff` with file paths (or before/after snippets). Mark **Not applied**. If source is unavailable, label examples illustrative; never apply them.
- **Approve:** Initial requests to "fix" or "implement" still mean propose first. Apply only a specific, current proposal explicitly approved by the user ("apply that diff", "fix it as proposed", or unambiguous "fix it"). "Looks good" is not approval; ask if unclear.
- **Apply:** Recheck affected files. If stale or scope changes, propose again. Otherwise make only approved edits, verify when possible, report results, and return to proposal mode.

Be concise; skip lengthy plans.
