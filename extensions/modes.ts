import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";

type ReadMode = "plan" | "propose";
type Mode = "off" | ReadMode | "apply";

const SAFE = ["read", "grep", "find", "ls"];

const PROMPTS = {
  plan: `PLAN MODE: Read-only. Investigate and produce a concise,
actionable implementation plan with verification steps.
Keep each revised plan self-contained so it can be executed
in a fresh session. Do not edit files. Wait for /apply.`,

  propose: `PROPOSE MODE: Read-only coding chat. Discuss code naturally.
When suggesting changes, show minimal, source-grounded diffs
or snippets marked "Not applied". Never edit files.
Wait for /apply.`,

  apply: `APPLY MODE: Implement only the latest agreed proposal.
If unclear or stale, ask before editing. Avoid unrelated
changes. Verify and summarize the result.`,
};

export default function (pi: ExtensionAPI) {
  let mode: Mode = "off";
  let previous: string[] | undefined;

  function status(ctx: ExtensionContext) {
    ctx.ui.setStatus("modes", mode === "off" ? undefined : mode.toUpperCase());
  }

  function readOnly() {
    const available = new Set(pi.getAllTools().map((t) => t.name));
    pi.setActiveTools(SAFE.filter((name) => available.has(name)));
  }

  function reset(ctx: ExtensionContext) {
    if (previous) pi.setActiveTools(previous);
    previous = undefined;
    mode = "off";
    status(ctx);
  }

  function toggle(target: ReadMode, args: string, ctx: ExtensionContext) {
    if (!ctx.isIdle() || ctx.hasPendingMessages()) {
      ctx.ui.notify("Agent is busy", "warning");
      return;
    }

    if (mode === target) {
      reset(ctx);
      ctx.ui.notify("Normal mode restored", "info");
      return;
    }

    if (mode === "off") previous = pi.getActiveTools();

    mode = target;
    readOnly();
    status(ctx);

    if (args.trim()) {
      pi.sendUserMessage(args.trim());
    } else {
      ctx.ui.notify(`${target} mode enabled`, "info");
    }
  }

  pi.registerCommand("plan", {
    description: "Toggle read-only planning",
    handler: async (args, ctx) => toggle("plan", args, ctx),
  });

  pi.registerCommand("propose", {
    description: "Toggle read-only coding chat",
    handler: async (args, ctx) => toggle("propose", args, ctx),
  });

  pi.registerCommand("apply", {
    description: "Implement the current plan or proposal",
    handler: async (args, ctx) => {
      if (mode !== "plan" && mode !== "propose") {
        ctx.ui.notify("Enable /plan or /propose first", "warning");
        return;
      }

      if (!ctx.isIdle() || ctx.hasPendingMessages()) {
        ctx.ui.notify("Agent is busy", "warning");
        return;
      }

      if (mode === "plan") {
        // Extract the last completed assistant response.
        const entry = [...ctx.sessionManager.getBranch()]
          .reverse()
          .find(
            (e) =>
              e.type === "message" &&
              e.message.role === "assistant" &&
              e.message.stopReason === "stop",
          );

        const plan =
          entry?.type === "message" && entry.message.role === "assistant"
            ? entry.message.content
                .filter((c) => c.type === "text")
                .map((c) => c.text)
                .join("\n")
                .trim()
            : "";

        if (!plan) {
          ctx.ui.notify("No completed plan found", "warning");
          return;
        }

        // Transfer only the plan, not the old conversation.
        const instructions = args.trim()
          ? `\nAdditional instructions: ${args.trim()}`
          : "";

        const kickoff = `Implement the following approved plan.

Inspect relevant files before editing. If the plan is
incomplete, unclear, or outdated, ask before making changes.
Follow project instructions, implement only the plan,
verify the result, and summarize what changed.

## Approved plan

${plan}${instructions}`;

        const parentSession = ctx.sessionManager.getSessionFile();

        try {
          const result = await ctx.newSession({
            ...(parentSession ? { parentSession } : {}),
            withSession: async (next) => {
              await next.sendUserMessage(kickoff);
            },
          });

          if (result.cancelled) {
            ctx.ui.notify("New session cancelled", "warning");
          }
        } catch (error) {
          ctx.ui.notify(String(error), "error");
        }

        return;
      }

      // Propose: apply in the current conversation.
      mode = "apply";
      pi.setActiveTools(previous ?? []);
      status(ctx);

      const extra = args.trim()
        ? ` Additional instructions: ${args.trim()}`
        : "";

      try {
        pi.sendUserMessage(
          `Implement only the latest agreed proposal.${extra} ` +
            `If unclear or outdated, ask before editing.`,
        );
      } catch (error) {
        mode = "propose";
        readOnly();
        status(ctx);
        ctx.ui.notify(String(error), "error");
      }
    },
  });

  pi.on("tool_call", async (event) => {
    if (
      (mode === "plan" || mode === "propose") &&
      !SAFE.includes(event.toolName)
    ) {
      return {
        block: true,
        reason: `${mode} mode: ${event.toolName} disabled`,
      };
    }
  });

  pi.on("before_agent_start", async (event) => {
    if (mode === "off") return;

    return {
      systemPrompt: `${event.systemPrompt}\n\n${PROMPTS[mode]}`,
    };
  });

  // Propose returns to read-only after one implementation run.
  pi.on("agent_settled", async (_event, ctx) => {
    if (mode !== "apply") return;

    mode = "propose";
    readOnly();
    status(ctx);
    ctx.ui.notify("Back to propose mode", "info");
  });

  pi.on("session_shutdown", async (_event, ctx) => reset(ctx));
  pi.on("session_start", async (_event, ctx) => reset(ctx));
}
