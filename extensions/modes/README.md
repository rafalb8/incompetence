# Pi Modes extension

Read-only **Plan** and **Chat** modes with `/apply`, optional planning/execution model selection, and native model autocomplete.

## Commands

| Command                     | Planning model    | Execution model       |
| --------------------------- | ----------------- | --------------------- |
| `/plan`                     | Current           | Current               |
| `/plan opus`                | Opus              | Original model        |
| `/plan opus coder`          | Opus              | Coder                 |
| `/plan opus:high coder:off` | Opus at `high`    | Coder at `off`        |
| `/plan :high`               | Current at `high` | Current (level unset) |

- `/plan` enters read-only planning. Send the planning request separately.
- A `:level` suffix on either argument sets that slot's thinking level: `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`. A bare `:level` (`/plan :high`) keeps the current model and only sets the planning level.
- `/chat` enters read-only coding discussion.
- `/apply` in Plan mode creates a fresh session using the execution model.
- `/apply` in Chat mode implements changes in the current session, then returns to Chat.
- `/apply --keep` in Plan mode implements changes in the current session, keeping the planning context.
- `--keep` must be the first argument; remaining text is added as execution instructions.
- `/apply <instructions>` adds execution instructions.
- Repeating `/plan` or `/chat` toggles the active mode off.
- Direct Plan ↔ Chat switching is not supported.

Plan accepts at most two model arguments (each with an optional `:level` suffix) and no prompt text.

Model completion inserts full `provider/model` identifiers. Suggestions respect scoped models when configured. Completion also offers `:level` suffixes once a `:` is typed.

Thinking levels are only applied when a `:level` suffix is present: a changed model otherwise gets its default level (`defaultThinkingLevel` / `modelThinkingLevels` settings, resolved by pi), an unchanged model keeps the current session level. Omitting `:level` never touches the level, so manually set levels survive `/apply --keep` and toggling Plan off.

Model ids containing colons stay addressable (`qwen/qwen3-coder:exacto`); append the level after the full id (`qwen/qwen3-coder:exacto:high`). A suffix that is not a level name (`:extreme`) is treated as part of the id and fails as "Unknown model". Pi clamps a level a model does not support and the extension warns about the reduction (`Thinking level high unavailable; using medium`).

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
- Exiting Plan without applying restores the original model and the thinking level the session had before `/plan` (not the model default).
- Manually switching models during planning does not change the execution model.
- Plan `/apply` uses the latest completed assistant response from the current planning period. Finish planning with a self-contained plan.
- Plan and Chat allow built-in read-only tools (`read`, `grep`, `find`, `ls`) and active tools explicitly annotated with `readOnlyHint: true`.
- Read-only annotations are tool-provided hints, not verified guarantees. This restriction is workflow control, not a security sandbox.
- If the execution-model handoff fails, tool calls are blocked and the turn is aborted where supported. Return to the planning session and retry after fixing model availability.
- Modes are session-local. Session switches and reloads clear temporary mode state.
- Chat `/apply` and Plan `/apply --keep` run in the current session; the kickoff message does not repeat the plan text.
- The newest completed plan is kept as a `<plan>` section of the system prompt during Plan and Apply, so the model always sees the current plan. Exploratory turns repeat it, plus the section copy.
- The `<plan>` section survives compaction: the plan is re-derived from the full session branch on every run, so the section lags one run behind a plan written in the run that just ran (which is what `/apply` picks up).
- Plan `/apply` hands that plan to the execution session inside the `HANDOFF` entry (`{ model, plan, thinking }`); the `<plan>` section is dropped when an Apply run completes; a crashed or aborted run keeps Apply mode and the plan.
- With `--keep`, the execution model is switched in the current session and the original model is restored when the turn settles. With `--keep` an unspecified `:level` leaves the level at the planning session level; in a fresh session the execution model starts at its model default unless `:level` was given.
- Footer status always shows the active mode, colored with theme tokens: `▶️ Normal` (blue), `📝 Plan` (amber), `💬 Chat` (violet), `🔨 Apply` (green). In Plan mode the planner and execution models follow (`📝 Plan opus:high → coder:low`); ids omit the provider prefix, `:off` is not shown, and a bare right-hand model means that model's default level. The arrow and the second model are omitted when neither the model nor a requested level changes.
- Plan `/apply` (without `--keep`) reports `🔨 Apply` in the new session while it works and returns to `▶️ Normal` when the Apply run completes; the executor model is kept in the new session, the planner model is restored only with `--keep`.
- A crashed or aborted Apply run keeps Apply mode and the saved plan; the next completed run settles normally and restores the planner model.
