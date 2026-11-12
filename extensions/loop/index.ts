import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createGuard, limit } from "./guard.ts";

export default function (pi: ExtensionAPI) {
  const guard = createGuard();

  // A new session or a new user prompt starts a fresh history.
  pi.on("session_start", () => guard.reset());
  pi.on("before_agent_start", () => guard.reset());

  pi.on("tool_call", (event) => {
    const reason = guard.check(event.toolName, event.input, limit(process.env));

    if (reason) return { block: true, reason };
  });
}
