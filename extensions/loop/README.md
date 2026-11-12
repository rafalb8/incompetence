# Pi Loop extension

Stops a model from repeating the same tool call over and over, which small or heavily quantized models tend to do. No commands and no dependencies beyond Pi and Node.js.

## Behavior

- A `tool_call` handler remembers the last 8 calls (tool name plus arguments, compared with keys sorted, so argument order does not matter).
- The 3rd identical call in that window is blocked with a reason telling the model the result would be the same and to change the arguments or approach. Calls to different tools or with different arguments never count against each other.
- Blocking the same call again 3 times switches the reason to "stop and tell the user what is stuck".
- An `edit` or `write` call clears the history, because files changed and an earlier call may now return something new.
- The history also resets at the start of a session and at the start of each user prompt.

## Configuration

Set `PI_LOOP_MAX` before starting Pi:

| Value            | Effect                            |
| ---------------- | --------------------------------- |
| unset or invalid | The 3rd identical call is blocked |
| `2` or more      | The Nth identical call is blocked |
| `0`              | Disable the guard                 |

## Limitations

- Only `edit` and `write` reset the history. If `bash` changes files (`sed -i`, `git checkout`), a later identical `bash` call such as `npm test` can still be blocked as a repeat; change its arguments or make an edit first.
- It compares exact arguments. A model that slightly rewords each attempt is not caught.
- A block does not abort the run; the model can keep calling other tools.
