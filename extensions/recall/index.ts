/** Recall — explicit memory writes, compact automatic recall for Pi. */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { all, load, paths, writeFile } from "./store.ts";
import { memoryText } from "./prompt.ts";
import { registerRecallTool } from "./tool.ts";

export default function (pi: ExtensionAPI) {
  registerRecallTool(pi);

  pi.on("before_agent_start", async (event, ctx) => {
    const options = event.systemPromptOptions;
    const p = paths(ctx.cwd);
    const trusted = ctx.isProjectTrusted();
    const store = await load(p, trusted);
    const memory = memoryText(store, p, trusted);
    if (memory) {
      options.sections.recall_memory = memory;
      options.promptGuidelines.push(
        "Check <recall_memory> and follow any saved memory that applies to the current task.",
      );
    } else delete options.sections.recall_memory;
    if (store.errors.length && ctx.hasUI)
      ctx.ui.notify(`Recall: ${store.errors.join("; ")}`, "warning");
  });

  pi.registerCommand("recall", {
    description: "Show memories or /recall forget <id>",
    handler: async (args, ctx) => {
      try {
        const p = paths(ctx.cwd);
        const store = await load(p, ctx.isProjectTrusted());
        const command = args.trim();
        const match = /^forget\s+([gp]-[a-f\d]{8})$/.exec(command);
        if (command && !match) {
          ctx.ui.notify("Usage: /recall or /recall forget <id>", "warning");
          return;
        }
        if (match) {
          const mem = all(store).find((m) => m.id === match[1]);
          if (!mem) {
            ctx.ui.notify("Memory not found or scope unavailable.", "warning");
            return;
          }
          await writeFile(
            p[mem.scope],
            store[mem.scope].filter((m) => m.id !== mem.id),
          );
          ctx.ui.notify(`Forgot [${mem.id}].`, "info");
          return;
        }
        const entries = all(store);
        const header = store.errors.length
          ? `Unavailable files:\n${store.errors.join("\n")}\n`
          : "";
        const body = entries.length
          ? entries.map((m) => `[${m.id}] (${m.scope}) ${m.text}`).join("\n")
          : "No available memories.";
        const output = header + body;
        ctx.ui.notify(
          output.length > 8000
            ? output.slice(0, 7950) +
                "\n[Truncated; use recall list to paginate]"
            : output,
          "info",
        );
      } catch (e) {
        ctx.ui.notify(
          `Recall: ${e instanceof Error ? e.message : String(e)}`,
          "error",
        );
      }
    },
  });
}
