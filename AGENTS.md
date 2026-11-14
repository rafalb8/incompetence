# Pi package: incompetence

## Layout

- `extensions/<name>/index.ts` — one extension per directory; `index.ts` is the entry point.
  - `init` — `/init` command that generates or improves `AGENTS.md` at the Git root; also registers `before_agent_start` / `session_start` handlers.
  - `modes` — `/plan`, `/chat`, `/apply`; blocks `tool_call` outside the allowed set.
  - `pideny` — `tool_call` handler that blocks calls using `.pideny` rule files (`tool:` and `file:` prefixes, gitignore semantics).
  - `recall` — model tool `recall` + `/recall` command; reads/writes `memory.md` in the agent dir (global) and `<repo>/.pi/memory.md` (project).
  - `trim` — `tool_result` handler that caps text tool output (default 6000 chars, `PI_TRIM_MAX_CHARS`; `0` disables) and a `/trim [chars|0|off|reset]` command to change it at runtime.
  - `loop` — `tool_call` handler that blocks the 3rd identical tool call since the last `edit`/`write` (`PI_LOOP_MAX`; `0` disables).
- `extensions/<name>/<helper>.ts` — internal modules (`prompt.ts`, `store.ts`, `tool.ts`, `models.ts`, `prompts.ts`, `policy.ts`, `shell.ts`, `readonly-bash.ts`, `truncate.ts`, `guard.ts`, `format.ts`).
- `skills/<name>/SKILL.md` — skill definitions (`primal`).
- No `prompts/` or `themes/` directories exist.

## Conventions

- Entry point is always `export default function (pi: ExtensionAPI) { ... }`; it only registers commands, tools, and event handlers.
- Import the host package as `import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";`.
- Import sibling modules with the `.ts` extension: `import { load } from "./store.ts";`. No build step, no `tsconfig.json`: Pi loads TS directly through `jiti`.
- Keep types and helpers in separate files; import types with `type Foo` inside the import list.
- 2-space indentation, double quotes, semicolons, `function` declarations.
- Put a `README.md` in the extension directory documenting commands, behavior, and limitations.

## package.json rules

- Host-provided packages (`@earendil-works/pi-coding-agent`) belong in `peerDependencies` with range `"*"`; never move them to `dependencies`, which breaks Pi's module mapping.
- Runtime imports needed by extensions go in `dependencies`; `.gitignore` currently contains only `node_modules/`.

## Verification

- No build, lint, or typecheck configuration. Unit tests cover only modules with no runtime import of the host package: `npm test` (`node --test` on `extensions/**/*.test.ts`, needs Node 22.18+ for TS type stripping).
- Tests live next to the module as `<name>.test.ts`; do not import `store.ts`/`prompt.ts` from tests (they load `@earendil-works/pi-coding-agent` at runtime).
- Extensions are otherwise validated only at load time. Try one without installing: `pi --extension ./extensions/recall/index.ts` (see pi `docs/extensions.md`).
- Read pi docs at the install location before using an API: `docs/extensions.md`, `docs/packages.md`, `docs/skills.md`; exact event/tool types live in `packages/coding-agent/src/core/extensions/types.ts` upstream.

## Notes

- `AGENTS.md` here is the file the `init` extension maintains (it probes `AGENTS.override.md`, `AGENTS.md`, `AGENTS.MD`, `CLAUDE.md`, `CLAUDE.MD` at the Git root).
- Extension factories must not start processes/sockets/watchers; long-lived resources belong in `session_start` or the command that needs them.
