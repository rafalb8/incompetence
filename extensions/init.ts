import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  pi.registerCommand("init", {
    description: "Generate project-specific AGENTS.md instructions",
    handler: async (_args, ctx) => {
      if (existsSync(join(ctx.cwd, "AGENTS.md"))) {
        ctx.ui.notify("AGENTS.md already exists; not overwriting.", "warning");
        return;
      }
      if (!pi.getActiveTools().includes("write")) {
        ctx.ui.notify(
          "Write tool unavailable. Exit /plan or enable writing first.",
          "warning",
        );
        return;
      }
      pi.sendUserMessage(
        `Inspect this repository and write AGENTS.md.

        This file guides future coding agents. It is NOT project documentation.

        Include only:
        - Verified setup, development, and test commands.
        - Coding conventions established by config or documentation.
        - Important project-specific rules needed to modify code safely.

        Exclude:
        - Framework or tool documentation and API details.
        - File inventories, versions, installation paths, and Git history.
        - Implementation patterns inferred from individual files.
        - Rules or restrictions not explicitly established by the project.

        Rules:
        - Do not invent commands, conventions, or restrictions.
        - Do not turn missing tooling or configuration into restrictions.
        - Do not claim features share implementation or enforcement unless
          the source explicitly confirms it.
        - Distinguish intended behavior from enforced guarantees.
        - Every instruction must be actionable and useful to future agents.
        - Describe actual behavior precisely; never imply that
          instructions enforce permissions or that unrelated
          features share implementation.

        Use short Markdown sections and actionable bullets.
        Omit empty sections. Maximum 12 bullets and 150 words.
        Fewer is better when the project needs little guidance.

        Write AGENTS.md at the repository root.`,
      );
    },
  });
}
