# Pi Trim extension

Caps the size of tool output before it enters the model context, for small local models with small context windows. One command, `/trim`, and no dependencies beyond Pi and Node.js.

## Behavior

- A `tool_result` handler limits each text part of a tool result to about 6000 characters (roughly 1500 tokens) plus a one-line note.
- `bash` output keeps the first 40% and the last 60% of the budget, because errors and summaries come last. All other tools (`read`, `grep`, `find`, `ls`, and custom tools) keep the start.
- Cuts happen on line boundaries when a boundary is near. The note says how many characters were omitted and suggests narrowing the request (`offset`/`limit`, `grep`, `head`, `tail`).
- Short output, images, and other non-text parts are left unchanged. `structuredContent` is passed through unchanged.

## Command

| Command       | Effect                                                            |
| ------------- | ----------------------------------------------------------------- |
| `/trim`       | Show the current limit                                            |
| `/trim 5000`  | Use that many characters (`200` or more)                          |
| `/trim 0`     | Disable trimming (`/trim off` does the same)                      |
| `/trim reset` | Go back to `PI_TRIM_MAX_CHARS`, or 6000 if it is unset or invalid |

The setting applies immediately to later tool results. It is not saved: it lasts until `/trim reset` or until Pi restarts or reloads, and it takes priority over `PI_TRIM_MAX_CHARS`.

## Configuration

Set `PI_TRIM_MAX_CHARS` before starting Pi to change the starting value:

| Value            | Effect                   |
| ---------------- | ------------------------ |
| unset or invalid | 6000 characters          |
| `200` or more    | Use that many characters |
| `0`              | Disable trimming         |

## Limitations

- The limit is in characters, not tokens; code and non-English text use more tokens per character.
- Only `content` is replaced; `details` is left as Pi produced it. The trimmed result is what the session stores, so the omitted text is not recoverable from the session.
- The limit is the same for every tool and every model. It is not scaled to the free context.
- Output that Pi's own tools already truncate is trimmed again, so an `offset`/`limit` read larger than the budget is cut.
