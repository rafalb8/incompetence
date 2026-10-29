import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import {
  availableModels,
  completeModels,
  modelId,
  resolveModel,
  type Model,
} from "./models";
import { PROMPTS, SAFE } from "./prompts";

type ReadMode = "plan" | "chat";
type Mode = "off" | ReadMode | "apply";

const HANDOFF = "modes-executor";
const HANDOFF_DONE = "modes-executor-done";

const LABEL = {
  off: "▶️ Normal",
  plan: "📝 Plan",
  chat: "💬 Chat",
  apply: "🔨 Apply",
} as const;

const COLOR = {
  off: "border",
  plan: "warning",
  chat: "accent",
  apply: "success",
} as const;

export default function (pi: ExtensionAPI) {
  let mode: Mode = "off";
  let previous: string[] | undefined;
  let plan:
    | {
        original: Model;
        execute: Model;
        start: string | null;
      }
    | undefined;

  let applyPlan = false;

  let completionContext: ExtensionContext | undefined;
  let handoff: "pending" | "ready" | "failed" = "pending";

  function status(ctx: ExtensionContext) {
    ctx.ui.setStatus(
      "modes",
      mode === "plan" && plan
        ? `${ctx.ui.theme.fg(COLOR.plan, LABEL.plan)} ${ctx.model?.id ?? "?"} → ${plan.execute.id}`
        : ctx.ui.theme.fg(COLOR[mode], LABEL[mode]),
    );
  }

  function isReadOnly(name: string) {
    if (SAFE.includes(name)) return true;

    return pi
      .getAllTools()
      .some(
        (tool) => tool.name === name && tool.annotations?.readOnlyHint === true,
      );
  }

  function readOnly() {
    const active = new Set(pi.getActiveTools());

    pi.setActiveTools(
      pi
        .getAllTools()
        .filter(
          (tool) =>
            SAFE.includes(tool.name) ||
            (active.has(tool.name) && tool.annotations?.readOnlyHint === true),
        )
        .map((tool) => tool.name),
    );
  }

  function reset(ctx: ExtensionContext) {
    if (previous) pi.setActiveTools(previous);
    previous = undefined;
    plan = undefined;
    mode = "off";
    status(ctx);
  }

  async function select(model: Model, ctx: ExtensionContext) {
    if (ctx.model && modelId(ctx.model) === modelId(model)) return;

    if (!(await pi.setModel(model))) {
      throw new Error(
        `Could not activate ${modelId(model)}. Check model credentials and configuration.`,
      );
    }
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
      ctx.ui.notify(`Already in ${LABEL[mode]} mode`, "warning");
      return;
    }

    // Repeating the active command toggles the mode off.
    if (mode === target) {
      try {
        if (plan) await select(plan.original, ctx);
      } catch (error) {
        ctx.ui.notify(String(error), "error");
        return;
      }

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
        const models = names.length ? await availableModels(ctx) : [];

        const planner = names[0] ? resolveModel(names[0], models) : original;

        const executor = names[1] ? resolveModel(names[1], models) : original;

        await select(planner, ctx);

        plan = {
          original,
          execute: executor,
          start: ctx.sessionManager.getLeafId(),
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
    ctx.ui.notify(`${LABEL[target]} mode enabled`, "info");
  }

  pi.registerCommand("plan", {
    description: "Toggle planning with optional planner and executor models",
    getArgumentCompletions: async (prefix) =>
      completionContext
        ? completeModels(prefix, await availableModels(completionContext))
        : null,
    handler: (args, ctx) => toggle("plan", args, ctx),
  });

  pi.registerCommand("chat", {
    description: "Toggle read-only coding chat",
    handler: (args, ctx) => toggle("chat", args, ctx),
  });

  pi.registerCommand("apply", {
    description:
      "Implement the current plan or proposed changes (--keep reuses the current session)",
    handler: async (args, ctx) => {
      if (mode !== "plan" && mode !== "chat") {
        ctx.ui.notify("Enable /plan or /chat first", "warning");
        return;
      }

      if (!ctx.isIdle() || ctx.hasPendingMessages()) {
        ctx.ui.notify("Agent is busy", "warning");
        return;
      }

      const words = args.trim().split(/\s+/).filter(Boolean);
      const keep = words[0] === "--keep";
      const instructions = words.slice(keep ? 1 : 0).join(" ");
      const extra = instructions
        ? `\nAdditional instructions: ${instructions}`
        : "";
      const fromPlan = mode === "plan";

      if (fromPlan) {
        if (!plan) return;

        if (!keep) {
          const branch = ctx.sessionManager.getBranch();
          const startId = plan.start;
          const start = startId
            ? branch.findIndex((entry) => entry.id === startId)
            : -1;

          if (startId && start < 0) {
            ctx.ui.notify("Planning context changed", "warning");
            return;
          }

          const entry = branch
            .slice(start + 1)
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
and summarize what changed.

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

        try {
          await select(plan.execute, ctx);
        } catch (error) {
          ctx.ui.notify(String(error), "error");
          return;
        }
      }

      applyPlan = fromPlan;
      mode = "apply";
      if (previous) pi.setActiveTools(previous);
      status(ctx);

      try {
        pi.sendUserMessage(
          (fromPlan
            ? "Implement the plan above in this session."
            : "Implement only the latest agreed changes.") +
            `${extra} If unclear or outdated, ask before editing.`,
        );
      } catch (error) {
        mode = fromPlan ? "plan" : "chat";
        readOnly();
        status(ctx);
        ctx.ui.notify(String(error), "error");
      }
    },
  });

  pi.on("tool_call", (event) => {
    if (handoff === "failed") {
      return {
        block: true,
        terminate: true,
        reason:
          "Execution model handoff failed. Return to the planning " +
          "session, fix model availability, and run /apply again.",
      };
    }

    if (mode !== "plan" && mode !== "chat") return;

    if (event.toolName === "recall") {
      const action = event.input.action;

      const allowed =
        action === "list" ||
        (mode === "chat" && (action === "save" || action === "forget"));

      if (!allowed) {
        return {
          block: true,
          reason: `${mode} mode: recall ${String(action)} disabled`,
        };
      }

      return;
    }

    if (!isReadOnly(event.toolName)) {
      return {
        block: true,
        reason: `${mode} mode: ${event.toolName} disabled`,
      };
    }
  });

  pi.on("before_agent_start", async (event, ctx) => {
    if (handoff === "failed") {
      ctx.abort();
      return;
    }

    // Check the new session's handoff once, after setup().
    if (handoff === "pending") {
      handoff = "ready";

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
        // Pi creates a new extension instance for the replacement session, so
        // the /apply command handler's mode state is gone. The persisted HANDOFF
        // entry (appended by setup(), before this handler runs) marks this session
        // as an execution session, and HANDOFF_DONE marks where it was consumed.
        mode = "apply";
        applyPlan = true;
        status(ctx);

        try {
          const executor = (await ctx.modelRegistry.getAvailable()).find(
            (model) => modelId(model) === target,
          );

          if (!executor) {
            throw new Error(`Execution model not found: ${target}`);
          }

          await select(executor, ctx);
          pi.appendEntry(HANDOFF_DONE, target);
        } catch (error) {
          handoff = "failed";
          ctx.ui.notify(String(error), "error");
          ctx.abort();
          return;
        }
      }
    }

    if (mode !== "off") {
      event.systemPromptOptions.sections.modes = PROMPTS[mode];
    }
  });

  pi.on("agent_settled", async (_event, ctx) => {
    if (mode !== "apply") return;

    if (!applyPlan) {
      mode = "chat";
      readOnly();
      status(ctx);
      ctx.ui.notify(`Back to ${LABEL.chat} mode`, "info");
      return;
    }

    try {
      if (plan) await select(plan.original, ctx);
    } catch (error) {
      ctx.ui.notify(String(error), "error");
    }

    reset(ctx);
    applyPlan = false;
  });

  pi.on("model_select", (_event, ctx) => status(ctx));

  pi.on("session_shutdown", (_event, ctx) => reset(ctx));

  pi.on("session_start", (_event, ctx) => {
    completionContext = ctx;
    handoff = "pending";
    reset(ctx);
  });
}
