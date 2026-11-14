import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { MIN_MAX, limit, parseCommand, truncateText } from "./truncate.ts";

export default function (pi: ExtensionAPI) {
  // Set by `/trim`; lasts until `/trim reset` or until Pi restarts or reloads.
  let override: number | undefined;

  const current = () => override ?? limit(process.env);

  pi.registerCommand("trim", {
    description:
      "Show or set the tool output limit in characters (0 disables, reset restores default)",
    handler: async (args, ctx) => {
      const command = parseCommand(args);

      if (command.action === "invalid") {
        ctx.ui.notify(
          `Usage: /trim [chars >= ${MIN_MAX} | 0 | off | reset]`,
          "warning",
        );
        return;
      }

      if (command.action === "set") override = command.value;

      const max = current();

      ctx.ui.notify(
        `Trim: ${max ? `${max} chars` : "off"}${override === undefined ? "" : " (set by /trim)"}`,
        "info",
      );
    },
  });

  pi.on("tool_result", (event) => {
    const max = current();

    if (!max) return;

    let changed = false;

    const content = event.content.map((part) => {
      if (part.type !== "text") return part;

      const text = truncateText(
        part.text,
        max,
        event.toolName === "bash" ? "headtail" : "head",
      );

      if (text === part.text) return part;

      changed = true;

      return { ...part, text };
    });

    if (!changed) return;

    // Replacing `content` drops structured content unless it is passed back.
    return {
      content,
      ...(event.structuredContent !== undefined
        ? { structuredContent: event.structuredContent }
        : {}),
    };
  });
}
