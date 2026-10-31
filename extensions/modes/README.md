# Pi Modes extension

Read-only **Plan** and **Chat** modes with `/apply`, optional planning/execution model selection, and native model autocomplete.

## Commands

| Command            | Planning model | Execution model |
| ------------------ | -------------- | --------------- |
| `/plan`            | Current        | Current         |
| `/plan opus`       | Opus           | Original model  |
| `/plan opus coder` | Opus           | Coder           |

- `/plan` enters read-only planning. Send the planning request separately.
- `/chat` enters read-only coding discussion.
- `/apply` in Plan mode creates a fresh session using the execution model.
- `/apply` in Chat mode implements changes in the current session, then returns to Chat.
- `/apply --keep` in Plan mode implements changes in the current session, keeping the planning context.
- `--keep` must be the first argument; remaining text is added as execution instructions.
- `/apply <instructions>` adds execution instructions.
- Repeating `/plan` or `/chat` toggles the active mode off.
- Direct Plan ↔ Chat switching is not supported.

Plan accepts at most two model arguments and no prompt text.

Model completion inserts full `provider/model` identifiers. Suggestions respect scoped models when configured.

## Example

```text
/plan opus coder
Plan a minimal refactor of the parser.
/apply

/chat
Should we simplify error handling?
/apply
```

## Notes

- With one model argument, the original model is used for execution.
- With two arguments, the second model is used for execution.
- Exiting Plan without applying restores the original model.
- Manually switching models during planning does not change the execution model.
- Plan `/apply` uses the latest completed assistant response from the current planning period. Finish planning with a self-contained plan.
- Plan and Chat allow built-in read-only tools (`read`, `grep`, `find`, `ls`) and active tools explicitly annotated with `readOnlyHint: true`.
- Read-only annotations are tool-provided hints, not verified guarantees. This restriction is workflow control, not a security sandbox.
- If the execution-model handoff fails, tool calls are blocked and the turn is aborted where supported. Return to the planning session and retry after fixing model availability.
- Modes are session-local. Session switches and reloads clear temporary mode state.
- Chat `/apply` and Plan `/apply --keep` run in the current session; the kickoff message does not repeat the plan text.
- The newest completed plan is kept as a `<plan>` section of the system prompt during Plan and Apply, so the model always sees the current plan. Exploratory turns repeat it, plus the section copy.
- The `<plan>` section survives compaction: the plan is re-derived from the full session branch on every run, so the section lags one run behind a plan written in the run that just ran (which is what `/apply` picks up).
- Plan `/apply` hands that plan to the execution session inside the `HANDOFF` entry (`{ model, plan }`); the `<plan>` section is dropped when Apply settles.
- With `--keep`, the execution model is switched in the current session and the original model is restored when the turn settles.
- Footer status always shows the active mode, colored with theme tokens: `▶️ Normal` (blue), `📝 Plan` (amber), `💬 Chat` (violet), `🔨 Apply` (green). In Plan mode the planner and execution models follow (`📝 Plan opus → gpt-5-coder`); ids omit the provider prefix.
- Plan `/apply` (without `--keep`) reports `🔨 Apply` in the new session while it works and returns to `▶️ Normal` when the run settles; the executor model is kept in the new session, the planner model is restored only with `--keep`.
