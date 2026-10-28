# Recall

A local-first memory extension for Pi. Memories are **written explicitly** and **recalled automatically**. No suggestions, background extraction, vector database, embeddings, or additional agent.

## Files

- `index.ts` — prompt hook and `/recall` command.
- `tool.ts` — one always-available model tool for listing, saving, updating, and forgetting.
- `store.ts` — storage, scope handling, and atomic single-file writes.
- `prompt.ts` — compact context and on-demand file references.

## Behavior

- **Explicit writes:** Tell Pi to remember, replace, or forget something in ordinary language (including alternative and non-English phrasing). Recall never saves on its own.
- **Automatic recall:** Below ~200 estimated tokens, Pi sees the memory facts with IDs. For larger stores, it sees an index of up to ~170 estimated tokens, plus the paths to the source memory files. The index may omit entries when full.
- **On-demand details:** Entries may reference `.md` or `.txt` files. Recall does not automatically read those files. Pi can open a reference with its existing `read` tool when needed.
- **Scopes:** Global memory applies everywhere. Project memory applies only in trusted projects. Saves check both available scopes for exact duplicates; semantic matching is reviewed by the model.
- **Idempotency:** Repeated identical facts are not saved twice. Project facts can be promoted to global, and deliberate project overrides may coexist with global defaults.

## Memory locations and format

| Scope   | File                                                                     |
| ------- | ------------------------------------------------------------------------ |
| Global  | `<Pi agent directory>/memory.md` (honors the configured agent directory) |
| Project | `<repository>/.pi/memory.md`                                             |

Example global `memory.md`:

```md
- [g-a1b2c3d4] In Go, prefer returning errors over panicking.
- [g-e5f6a7b8] Architecture notes: docs/architecture.md
```

Each nonblank line must be exactly `- [g-12345678] text` or `- [p-12345678] text` for its scope. IDs contain eight lowercase hexadecimal digits. **Headings, comments, and other Markdown are rejected** rather than silently discarded during a write. Empty lines are allowed. The maximum file size is 64 KiB, and a single saved fact is limited to 500 characters.

Deleting the final entry removes the corresponding `memory.md`; it does not remove the parent `.pi` directory. Project memory may be committed to Git if desired.

## Commands

- `/recall` — show currently available global and project memories.
- `/recall forget <id>` — delete an entry by ID.

The model tool `recall` supports `list`, `save`, and `forget`. `list` returns both scopes by default, supports `scope` filtering, and paginates using `offset` (30 entries per page). A semantic save involving existing facts first returns a review token; the model compares entries and then chooses **same**, **replace**, **new**, or **exception**. For large stores, it can inspect further pages or read the underlying files before deciding.

## Limitations

- A malformed or oversized memory file remains untouched, and the other scope can still be listed, recalled, or forgotten. **Saves are blocked** until all accessible memory files can be read, so duplicate detection never silently runs on partial data.
- Cross-scope checks cover the current trusted project and global memory, not every repository on disk.
- Semantic equivalence and when to read referenced files depend on the model; neither is guaranteed.
- The compact index may omit entries; its footer points to the source files for complete context.
- Per-file writes use atomic rename. Separate Pi processes are not cross-process locked, and moving memories between scopes is not transactional.
