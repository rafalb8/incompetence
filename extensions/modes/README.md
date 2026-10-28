# Pi Modes extension

Read-only **Plan** and **Chat** modes with `/apply`, plus optional planning/execution model selection and native `/plan` model suggestions.

## Commands

| Command | Planning model | Model used by Plan `/apply` |
|---|---|---|
| `/plan` | Current | Current |
| `/plan plan_model` | `plan_model` | Model active before `/plan` |
| `/plan plan_model act_model` | `plan_model` | `act_model` |

`/plan` only toggles Plan mode; its optional arguments are **model names**, never a task prompt. Autocomplete works for both model positions and inserts `provider/model` names. Names must match a unique available model.

- **Plan:** read-only (`read`, `grep`, `find`, `ls`). Send your planning request as a separate message. `/apply` starts a **new session**, with the selected execution model, and sends the most recent completed assistant reply from the current planning period as the approved plan.
- **Chat:** `/chat` enters read-only coding discussion. `/apply` implements the latest agreed changes in the **same session**, then returns to Chat mode.
- Repeating the active `/plan` or `/chat` toggles it off. Exiting Plan restores the original model. **Plan ↔ Chat direct switching is not allowed.**
- `/apply optional instructions` appends instructions to the implementation request.

Example:

```text
/plan opus sonnet
> Plan a minimal refactor of the parser.
/apply

/chat
> Should we simplify error handling?
/apply
```

Model names such as `opus` and `sonnet` are examples, not hardcoded aliases. The model registry determines which names are available.

## Notes

- Plan's selected execution model is captured when entering Plan mode, even if you manually change the planning model afterward.
- If the handoff to the execution model fails, the extension requests an abort and blocks tool calls instead of silently allowing edits on the wrong model. Exact abort behavior depends on the Pi runtime.
- Modes are intentionally **session-local**. Session switches and reloads clear the temporary mode state.
- The tool allowlist is for workflow control, not a security sandbox.
