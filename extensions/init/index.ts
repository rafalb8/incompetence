import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { GUIDANCE, SECTION, task } from "./prompt.ts";

const CONTEXT_FILES = [
  "AGENTS.override.md",
  "AGENTS.md",
  "AGENTS.MD",
  "CLAUDE.md",
  "CLAUDE.MD",
];

export default function (pi: ExtensionAPI) {
  let pending = false;

  pi.registerCommand("init", {
    description: "Generate or improve project-specific AGENTS.md",
    handler: async (args, ctx) => {
      if (args.trim()) {
        ctx.ui.notify("Usage: /init", "warning");
        return;
      }

      let root = ctx.cwd;

      try {
        const result = await pi.exec("git", ["rev-parse", "--show-toplevel"], {
          cwd: ctx.cwd,
          timeout: 3000,
        });

        if (result.code === 0 && result.stdout.trim()) {
          root = result.stdout.trim();
        }
      } catch {
        // Use cwd outside Git repositories.
      }

      const existing = CONTEXT_FILES.find((name) =>
        existsSync(join(root, name)),
      );

      if (existing && existing !== "AGENTS.md") {
        ctx.ui.notify(
          `Existing project instructions: ${join(root, existing)}. Not replacing or shadowing them.`,
          "warning",
        );
        return;
      }

      const tool = existing ? "edit" : "write";

      if (!pi.getActiveTools().includes(tool)) {
        ctx.ui.notify(
          `${tool} tool unavailable. Exit read-only mode or enable it first.`,
          "warning",
        );
        return;
      }

      const target = join(root, "AGENTS.md");

      pending = true;
      try {
        pi.sendUserMessage(task(root, target, Boolean(existing)));
      } catch (error) {
        pending = false;
        ctx.ui.notify(String(error), "error");
      }
    },
  });

  pi.on("before_agent_start", (event) => {
    if (!pending || event.messageType !== "user") return;
    pending = false;
    event.systemPromptOptions.sections[SECTION] = GUIDANCE;
  });

  pi.on("session_start", () => {
    pending = false;
  });
}
