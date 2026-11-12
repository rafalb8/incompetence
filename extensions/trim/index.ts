import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { limit, truncateText } from "./truncate.ts";

export default function (pi: ExtensionAPI) {
  pi.on("tool_result", (event) => {
    const max = limit(process.env);

    if (!max) return;

    let changed = false;

    const content = event.content.map((part) => {
      if (part.type !== "text") return part;

      const text = truncateText(part.text, max, event.toolName === "bash" ? "headtail" : "head");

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
