# Pi Init extension

Adds `/init`, which asks the model to create or improve a project-specific `AGENTS.md` at the Git root.

## Command

| Command | Behavior                                                                  |
| ------- | ------------------------------------------------------------------------- |
| `/init` | Sends a task message; takes no arguments (anything else shows the usage). |

## Behavior

- The root is `git rev-parse --show-toplevel`, or the current directory outside a Git repository.
- Existing context files are probed in this order: `AGENTS.override.md`, `AGENTS.md`, `AGENTS.MD`, `CLAUDE.md`, `CLAUDE.MD`.
- If the first one found is not `AGENTS.md`, `/init` stops with a warning and changes nothing, so it never shadows or replaces another instruction file.
- With no file, the model may create `AGENTS.md` (needs the `write` tool). With an existing `AGENTS.md`, it makes minimal edits (needs the `edit` tool). If nothing useful can be established, it writes nothing.
- While the `/init` run starts, an `agents_md` system-prompt section tells the model to include only facts verified by inspection, prefer exact commands and paths, avoid duplicating other context files, and keep the file under 40 lines, because it is sent on every turn.

## Limitations

- Disabled in Plan and Chat modes, because `write` and `edit` are not active there. Exit the mode first.
- The 40-line target is guidance only; nothing enforces it.
- The quality of the result depends on how well the active model inspects the repository.
