import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { completeModels, modelId, resolveModel, type Model } from "./models";
import { PROMPTS, SAFE } from "./prompts";

type ReadMode = "plan" | "chat";
type Mode = "off" | ReadMode | "apply";

const HANDOFF = "modes-executor";
const HANDOFF_DONE = "modes-executor-done";

export default function (pi: ExtensionAPI) {
  let mode: Mode = "off";
  let previous: string[] | undefined;
  let plan:
    | {
        original: Model;
        execute: Model;
        start: number;
      }
    | undefined;
  let registry: ExtensionContext["modelRegistry"] | undefined;
  let handoffFailed = false;

  function status(ctx: ExtensionContext) {
    ctx.ui.setStatus(
      "modes",
      mode === "plan" && plan
        ? `PLAN ${ctx.model?.id ?? "?"} → ${plan.execute.id}`
        : mode === "off"
          ? undefined
          : mode.toUpperCase(),
    );
  }

  function readOnly() {
    const available = new Set(pi.getAllTools().map((tool) => tool.name));
    pi.setActiveTools(SAFE.filter((name) => available.has(name)));
  }

  function reset(ctx: ExtensionContext) {
    if (previous) pi.setActiveTools(previous);
    previous = undefined;
    plan = undefined;
    mode = "off";
    status(ctx);
  }

  async function select(model: Model, ctx: ExtensionContext) {
    if (ctx.model && modelId(ctx.model) === modelId(model)) return true;

    try {
      if (await pi.setModel(model)) return true;
    } catch (error) {
      ctx.ui.notify(String(error), "error");
      return false;
    }

    ctx.ui.notify(`Model unavailable: ${modelId(model)}`, "error");
    return false;
  }

  async function toggle(target: ReadMode, args: string, ctx: ExtensionContext) {
    if (!ctx.isIdle() || ctx.hasPendingMessages()) {
      ctx.ui.notify("Agent is busy", "warning");
      return;
    }

    if (target === "chat" && args.trim()) {
      ctx.ui.notify("Usage: /chat", "error");
      return;
    }

    if (mode !== "off" && mode !== target) {
      ctx.ui.notify(`Already in ${mode.toUpperCase()} mode`, "warning");
      return;
    }

    // Repeating the active mode command toggles it off.
    if (mode === target) {
      if (plan && !(await select(plan.original, ctx))) return;
      reset(ctx);
      ctx.ui.notify("Normal mode restored", "info");
      return;
    }

    if (target === "plan") {
      if (!ctx.model) {
        ctx.ui.notify("No active model", "error");
        return;
      }

      const names = args.trim().split(/\s+/).filter(Boolean);
      if (names.length > 2) {
        ctx.ui.notify("Usage: /plan [planner] [executor]", "error");
        return;
      }

      const original = ctx.model;

      try {
        const models = names.length
          ? await ctx.modelRegistry.getAvailable()
          : [];
        const planner = names[0] ? resolveModel(names[0], models) : original;
        const executor = names[1] ? resolveModel(names[1], models) : original;
        if (!(await select(planner, ctx))) return;

        plan = {
          original,
          execute: executor,
          start: ctx.sessionManager.getBranch().length,
        };
      } catch (error) {
        ctx.ui.notify(String(error), "error");
        return;
      }
    }

    previous = pi.getActiveTools();
    mode = target;
    readOnly();
    status(ctx);
    ctx.ui.notify(`${target} mode enabled`, "info");
  }

  pi.registerCommand("plan", {
    description: "Toggle planning with optional planner and executor models",
    getArgumentCompletions: async (prefix) =>
      registry ? completeModels(prefix, await registry.getAvailable()) : null,
    handler: (args, ctx) => toggle("plan", args, ctx),
  });

  pi.registerCommand("chat", {
    description: "Toggle read-only coding chat",
    handler: (args, ctx) => toggle("chat", args, ctx),
  });

  pi.registerCommand("apply", {
    description: "Implement the current plan or proposed changes",
    handler: async (args, ctx) => {
      if (mode !== "plan" && mode !== "chat") {
        ctx.ui.notify("Enable /plan or /chat first", "warning");
        return;
      }

      if (!ctx.isIdle() || ctx.hasPendingMessages()) {
        ctx.ui.notify("Agent is busy", "warning");
        return;
      }

      const extra = args.trim()
        ? `\nAdditional instructions: ${args.trim()}`
        : "";

      if (mode === "plan") {
        if (!plan) return;

        const entry = ctx.sessionManager
          .getBranch()
          .slice(plan.start)
          .reverse()
          .find(
            (entry) =>
              entry.type === "message" &&
              entry.message.role === "assistant" &&
              entry.message.stopReason === "stop",
          );

        const text =
          entry?.type === "message" && entry.message.role === "assistant"
            ? entry.message.content
                .filter((content) => content.type === "text")
                .map((content) => content.text)
                .join("\n")
                .trim()
            : "";

        if (!text) {
          ctx.ui.notify("No completed plan found", "warning");
          return;
        }

        const kickoff = `Implement the following approved plan.

Inspect relevant files before editing. If the plan is
incomplete, unclear, or outdated, ask before making changes.
Follow project instructions, implement only the plan,
verify the result, and summarize what changed.

## Approved plan

${text}${extra}`;

        const parent = ctx.sessionManager.getSessionFile();
        const executor = modelId(plan.execute);

        try {
          const result = await ctx.newSession({
            ...(parent ? { parentSession: parent } : {}),
            setup: async (sm) => {
              sm.appendCustomEntry(HANDOFF, executor);
            },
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

      // Chat applies changes in the current session, then returns to Chat.
      mode = "apply";
      pi.setActiveTools(previous ?? []);
      status(ctx);

      try {
        pi.sendUserMessage(
          `Implement only the latest agreed changes.${extra} ` +
            "If unclear or outdated, ask before editing.",
        );
      } catch (error) {
        mode = "chat";
        readOnly();
        status(ctx);
        ctx.ui.notify(String(error), "error");
      }
    },
  });

  pi.on("tool_call", (event) => {
    if (
      handoffFailed ||
      ((mode === "plan" || mode === "chat") && !SAFE.includes(event.toolName))
    ) {
      return {
        block: true,
        reason: handoffFailed
          ? "Execution model handoff failed"
          : `${mode} mode: ${event.toolName} disabled`,
      };
    }
  });

  pi.on("before_agent_start", async (event, ctx) => {
    // setup() runs after session_start. The kickoff user message follows
    // the handoff marker, so inspect the branch rather than just the leaf.
    const branch = ctx.sessionManager.getBranch();
    let target: string | undefined;

    for (let i = branch.length - 1; i >= 0; i--) {
      const entry = branch[i];
      if (entry.type !== "custom") continue;
      if (entry.customType === HANDOFF_DONE) break;
      if (entry.customType === HANDOFF) {
        if (typeof entry.data === "string") target = entry.data;
        break;
      }
    }

    if (target) {
      try {
        const executor = (await ctx.modelRegistry.getAvailable()).find(
          (model) => modelId(model) === target,
        );
        if (!executor || !(await select(executor, ctx))) {
          throw new Error(`Execution model unavailable: ${target}`);
        }
        pi.appendEntry(HANDOFF_DONE, target);
        handoffFailed = false;
      } catch (error) {
        handoffFailed = true;
        ctx.ui.notify(String(error), "error");
        ctx.abort();
      }
    }

    if (mode === "off") return;
    return { systemPrompt: `${event.systemPrompt}\n\n${PROMPTS[mode]}` };
  });

  pi.on("agent_settled", (_event, ctx) => {
    if (mode !== "apply") return;
    mode = "chat";
    readOnly();
    status(ctx);
    ctx.ui.notify("Back to chat mode", "info");
  });

  pi.on("model_select", (_event, ctx) => status(ctx));
  pi.on("session_shutdown", (_event, ctx) => reset(ctx));
  pi.on("session_start", (_event, ctx) => {
    registry = ctx.modelRegistry;
    handoffFailed = false;
    reset(ctx);
  });
}
