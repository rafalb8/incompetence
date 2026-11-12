/** One always-available model tool for explicit memory operations. */
import { randomBytes } from "node:crypto";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import {
  all,
  load,
  normalize,
  paths,
  problems,
  token,
  writeFile,
  type Memory,
  type Scope,
  type Store,
} from "./store.ts";

const PAGE_SIZE = 30;
const MAX_MEMORY_LENGTH = 500;
const result = (text: string) => ({
  content: [{ type: "text" as const, text }],
  details: {},
});
const warnings = (s: Store) =>
  problems(s).length ? `Memory file problems:\n${problems(s).join("\n")}\n` : "";

function page(entries: Memory[], offset: number): string {
  if (!entries.length) return "No saved memories.";
  const slice = entries.slice(offset, offset + PAGE_SIZE);
  const body = slice.map((m) => `[${m.id}] (${m.scope}) ${m.text}`).join("\n");
  const next = offset + slice.length;
  return (
    `${body || "No entries at this offset."}\nShowing ${offset + (slice.length ? 1 : 0)}–${next} of ${entries.length}.` +
    (next < entries.length ? ` List again with offset=${next} for more.` : "")
  );
}

export function registerRecallTool(pi: ExtensionAPI) {
  pi.registerTool({
    name: "recall",
    label: "Recall",
    description:
      "List, save, update, or forget persistent global/project memories. Never write unless the user explicitly requests it. Check both scopes for duplicates before saving.",
    promptSnippet:
      "Manage saved memories (explicit save/forget, or inspect existing facts)",
    promptGuidelines: [
      "Use recall for explicit user requests to remember, change, or forget a fact. Do not save memories on your own.",
    ],
    executionMode: "sequential",
    parameters: Type.Object({
      action: Type.Union([
        Type.Literal("list"),
        Type.Literal("save"),
        Type.Literal("forget"),
      ]),
      text: Type.Optional(
        Type.String({
          description: "One concise durable memory; required for save",
        }),
      ),
      scope: Type.Optional(
        Type.Union([Type.Literal("global"), Type.Literal("project")], {
          description:
            "Required for save; optional filter for list. List defaults to both scopes.",
        }),
      ),
      offset: Type.Optional(
        Type.Integer({
          minimum: 0,
          description: "Pagination offset for list (page size 30)",
        }),
      ),
      id: Type.Optional(
        Type.String({
          description: "Existing memory ID for forget/same/replace/exception",
        }),
      ),
      review: Type.Optional(
        Type.String({
          description: "Review token returned by first save attempt",
        }),
      ),
      decision: Type.Optional(
        Type.Union([
          Type.Literal("new"),
          Type.Literal("same"),
          Type.Literal("replace"),
          Type.Literal("exception"),
        ]),
      ),
    }),
    async execute(_id, args, _signal, _onUpdate, ctx) {
      try {
        const trusted = ctx.isProjectTrusted();
        const p = paths(ctx.cwd);
        const store = await load(p, trusted);
        const entries = all(store);

        if (args.action === "list") {
          const selected = args.scope ? store[args.scope] : entries;
          return result(warnings(store) + page(selected, args.offset ?? 0));
        }
        if (args.action === "forget") {
          const mem = entries.find((m) => m.id === args.id);
          if (!mem)
            return result(
              warnings(store) +
                "Memory not found or scope unavailable; nothing changed.",
            );
          // Rewriting would silently delete the lines that were ignored on read.
          if (store.skipped[mem.scope])
            return result(
              warnings(store) + "Forget blocked until this file is repaired; no change.",
            );
          await writeFile(
            p[mem.scope],
            store[mem.scope].filter((m) => m.id !== mem.id),
          );
          return result(warnings(store) + `Forgot [${mem.id}].`);
        }

        // A save must inspect both scopes. Missing/corrupt files cannot be mistaken for empty ones.
        if (problems(store).length)
          return result(
            warnings(store) +
              "Save blocked until these files are repaired; no change.",
          );
        const raw = args.text ?? "";
        const text = raw.replace(/\s+/g, " ").trim();
        const scope = args.scope;
        if (!text || text.length > MAX_MEMORY_LENGTH || /[\r\n]/.test(raw)) {
          return result(
            `Supply one memory (1–${MAX_MEMORY_LENGTH} characters, one line).`,
          );
        }
        if (!scope)
          return result(
            "Choose global (cross-project) or project (repository-specific); no change.",
          );
        if (scope === "project" && !trusted)
          return result(
            "Project is not trusted; project memory is unavailable.",
          );

        const key = normalize(text);
        const matches = entries.filter((m) => normalize(m.text) === key);
        if (matches.length) {
          const global = matches.find((m) => m.scope === "global");
          if (global) {
            const extraGlobals = matches.some(
              (m) => m.scope === "global" && m.id !== global.id,
            );
            const extraProjects = matches.some((m) => m.scope === "project");
            if (extraGlobals)
              await writeFile(
                p.global,
                store.global.filter(
                  (m) => normalize(m.text) !== key || m.id === global.id,
                ),
              );
            if (extraProjects)
              await writeFile(
                p.project,
                store.project.filter((m) => normalize(m.text) !== key),
              );
            return result(
              extraGlobals || extraProjects
                ? `Already global as [${global.id}]; removed exact duplicates.`
                : `Already remembered globally as [${global.id}]; no change.`,
            );
          }
          const existing = matches[0];
          if (scope === "global") {
            const fresh: Memory = {
              id: makeId(scope, entries),
              text: existing.text,
              scope,
            };
            await writeFile(p.global, [...store.global, fresh]);
            await writeFile(
              p.project,
              store.project.filter((m) => normalize(m.text) !== key),
            );
            return result(`Promoted [${existing.id}] to global [${fresh.id}].`);
          }
          if (matches.length > 1) {
            await writeFile(
              p.project,
              store.project.filter(
                (m) => normalize(m.text) !== key || m.id === existing.id,
              ),
            );
            return result(
              `Already remembered as [${existing.id}] (project); removed exact duplicates.`,
            );
          }
          return result(
            `Already remembered as [${existing.id}] (project); no change.`,
          );
        }

        // The model reviews semantic duplicates. A token prevents applying a stale decision.
        const review = token(store, text, scope);
        if (entries.length && (args.review !== review || !args.decision)) {
          const preview = page(entries, 0);
          return result(
            `REVIEW REQUIRED — nothing saved. Compare meaning across both scopes.\n${preview}\n` +
              `If truncated, use recall list with offsets (or read the memory files) before choosing 'new'.\n` +
              `Resubmit with review=${review} and decision: same + id (equivalent),` +
              ` replace + id (superseded), new (distinct), exception + global id (project override).`,
          );
        }

        const decision = args.decision ?? "new";
        const existing = entries.find((m) => m.id === args.id);
        if (decision === "same" || decision === "replace") {
          if (!existing)
            return result("An existing memory ID is required; no change.");
          if (
            decision === "same" &&
            (scope !== "global" || existing.scope === "global")
          ) {
            return result(
              `Already remembered as [${existing.id}] (${existing.scope}); no change.`,
            );
          }
        }
        if (
          decision === "exception" &&
          (scope !== "project" || !existing || existing.scope !== "global")
        ) {
          return result(
            "A project override requires a global memory ID; no change.",
          );
        }
        if (
          decision === "replace" &&
          existing?.scope === "global" &&
          scope === "project"
        ) {
          return result(
            "Cannot demote a global memory to project; use exception for a project override.",
          );
        }

        const entry: Memory = {
          id:
            decision === "replace" && existing?.scope === scope
              ? existing.id
              : makeId(scope, entries),
          scope,
          text: decision === "same" && existing ? existing.text : text,
        };
        if (decision === "same" || decision === "replace") {
          const source = existing!.scope;
          if (source === scope) {
            await writeFile(
              p[scope],
              store[scope].map((m) => (m.id === existing!.id ? entry : m)),
            );
          } else {
            // Destination first: an interrupted promotion may duplicate, but never lose a fact.
            await writeFile(p[scope], [...store[scope], entry]);
            await writeFile(
              p[source],
              store[source].filter((m) => m.id !== existing!.id),
            );
          }
          return result(
            `${decision === "same" ? "Promoted" : "Replaced"} [${existing!.id}] with [${entry.id}] (${scope}).`,
          );
        }
        await writeFile(p[scope], [...store[scope], entry]);
        return result(
          decision === "exception"
            ? `Added project override [${entry.id}] for global [${existing!.id}]; global memory kept.`
            : `Remembered [${entry.id}] (${scope}).`,
        );
      } catch (e) {
        return result(
          `Recall error; changes may be incomplete: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    },
  });
}

function makeId(scope: Scope, existing: Memory[]): string {
  const used = new Set(existing.map((m) => m.id));
  let id: string;
  do {
    id = `${scope === "global" ? "g" : "p"}-${randomBytes(4).toString("hex")}`;
  } while (used.has(id));
  return id;
}
