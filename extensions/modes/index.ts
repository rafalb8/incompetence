import type {
  AgentActivityOutcome,
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import {
  availableModels,
  completeModels,
  modelId,
  parseToken,
  parseThinking,
  resolveModel,
  type Level,
  type Model,
} from "./models.ts";
import { PROMPTS, PLAN_SECTION, SAFE } from "./prompts.ts";
import { bashDenial } from "./readonly-bash.ts";

type ReadMode = "plan" | "chat";
type Mode = "off" | ReadMode | "apply";

const HANDOFF = "modes-executor";
const HANDOFF_DONE = "modes-executor-done";

const MODE = {
  off: { label: "▶️ Normal", color: "border" },
  plan: { label: "📝 Plan", color: "warning" },
  chat: { label: "💬 Chat", color: "accent" },
  apply: { label: "🔨 Apply", color: "success" },
} as const;

function tag(id: string | undefined, level: Level) {
  return id ? (level === "off" ? id : `${id}:${level}`) : "?";
}

export default function (pi: ExtensionAPI) {
  let mode: Mode = "off";
  let previous: string[] | undefined;
  let plan:
    | {
        original: Model;
        planner: Model;
        plannerLevel: Level;
        execute: Model;
        start: string | null;
        originalLevel: Level;
        executeLevel: Level | undefined;
      }
    | undefined;

  let applyPlan = false;
  let savedPlan = "";
  let handoffPlan = "";

  let runOutcome: AgentActivityOutcome = "completed";

  let completionContext: ExtensionContext | undefined;
  let handoff: "pending" | "ready" | "failed" = "pending";

  function status(ctx: ExtensionContext) {
    const label = MODE[mode];
    let text = ctx.ui.theme.fg(label.color, label.label);

    if (mode === "plan" && plan) {
      const level = pi.getThinkingLevel();
      const from = tag(ctx.model?.id, level);
      const to = plan.executeLevel ? tag(plan.execute.id, plan.executeLevel) : plan.execute.id;
      const switching = ctx.model?.id !== plan.execute.id || (plan.executeLevel ?? level) !== level;

      text += switching ? ` ${from} → ${to}` : ` ${from}`;
    }

    ctx.ui.setStatus("modes", text);
  }

  function isSafe(name: string) {
    return (
      SAFE.includes(name) ||
      pi
        .getAllTools()
        .some(
          (tool) =>
            tool.name === name && tool.annotations?.readOnlyHint === true,
        )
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
            // bash stays visible; the tool_call handler limits it to read-only commands.
            (active.has(tool.name) && (isSafe(tool.name) || tool.name === "bash")),
        )
        .map((tool) => tool.name),
    );
  }

  function reset(ctx: ExtensionContext) {
    if (previous) pi.setActiveTools(previous);
    previous = undefined;
    plan = undefined;
    mode = "off";
    savedPlan = "";
    status(ctx);
  }

  function busy(ctx: ExtensionContext) {
    if (!ctx.isIdle() || ctx.hasPendingMessages()) {
      ctx.ui.notify("Agent is busy", "warning");
      return true;
    }

    return false;
  }

  function assistantMessages(ctx: ExtensionContext) {
    const branch = ctx.sessionManager.getBranch();
    const start = branch.findIndex((entry) => entry.id === plan?.start);

    if (start < 0) return [];

    return branch
      .slice(start + 1)
      .flatMap((entry) =>
        entry.type === "message" && entry.message.role === "assistant"
          ? [entry.message]
          : [],
      );
  }

  /** True when the newest assistant reply hit the output limit, so any plan in it is cut off. */
  function planTruncated(ctx: ExtensionContext) {
    return assistantMessages(ctx).at(-1)?.stopReason === "length";
  }

  function planText(ctx: ExtensionContext) {
    const message = assistantMessages(ctx)
      .reverse()
      .find((message) => message.stopReason === "stop");

    if (!message) return "";

    return message.content
      .filter((content) => content.type === "text")
      .map((content) => content.text)
      .join("\n")
      .trim();
  }

  function compacted(ctx: ExtensionContext) {
    return ctx.sessionManager.getBranch().some((entry) => entry.type === "compaction");
  }

  async function select(model: Model, ctx: ExtensionContext) {
    if (ctx.model && modelId(ctx.model) === modelId(model)) return;

    if (!(await pi.setModel(model))) {
      throw new Error(
        `Could not activate ${modelId(model)}. Check model credentials and configuration.`,
      );
    }
  }

  function setThinking(level: Level, ctx: ExtensionContext) {
    pi.setThinkingLevel(level);

    const applied = pi.getThinkingLevel();

    if (applied !== level) ctx.ui.notify(`Thinking level ${level} unavailable; using ${applied}`, "warning");
  }

  async function restore(ctx: ExtensionContext) {
    if (!plan) return;

    await select(plan.original, ctx);
    setThinking(plan.originalLevel, ctx);
  }

  async function toggle(target: ReadMode, args: string, ctx: ExtensionContext) {
    if (busy(ctx)) return;

    if (target === "chat" && args.trim()) {
      ctx.ui.notify("Usage: /chat", "error");
      return;
    }

    if (mode !== "off" && mode !== target) {
      ctx.ui.notify(`Already in ${MODE[mode].label} mode`, "warning");
      return;
    }

    // Repeating the active command toggles the mode off.
    if (mode === target) {
      try {
        await restore(ctx);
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
        ctx.ui.notify("Usage: /plan [planner[:level]] [executor[:level]]", "error");
        return;
      }

      const slots = names.map((name) => parseToken(name));
      const original = ctx.model;
      const originalLevel = pi.getThinkingLevel();

      try {
        const models = slots.some((slot) => slot.query) ? await availableModels(ctx) : [];

        const plannerQuery = slots[0]?.query ?? "";
        const executorQuery = slots[1]?.query ?? "";

        const planner = plannerQuery ? resolveModel(plannerQuery, models) : original;
        const executor = executorQuery ? resolveModel(executorQuery, models) : original;
        const plannerLevel = slots[0]?.level;

        await select(planner, ctx);

        if (plannerLevel) setThinking(plannerLevel, ctx);

        plan = {
          original,
          planner,
          plannerLevel: pi.getThinkingLevel(),
          execute: executor,
          start: ctx.sessionManager.getLeafId(),
          originalLevel,
          executeLevel: slots[1]?.level,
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
    ctx.ui.notify(`${MODE[target].label} mode enabled`, "info");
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

      if (busy(ctx)) return;

      const words = args.trim().split(/\s+/).filter(Boolean);
      const keep = words[0] === "--keep";
      const instructions = words.slice(keep ? 1 : 0).join(" ");
      const extra = instructions
        ? `\nAdditional instructions: ${instructions}`
        : "";
      const fromPlan = mode === "plan";

      if (fromPlan) {
        // mode === "plan" implies plan, but the checker cannot see that invariant.
        if (!plan) return;

        if (planTruncated(ctx)) {
          ctx.ui.notify(
            "The last reply stopped at the output limit, so the plan is cut off. Ask for a shorter plan, then run /apply again.",
            "warning",
          );
          return;
        }

        if (!keep) {
          const text = planText(ctx);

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
          const level = plan.executeLevel;

          try {
            const result = await ctx.newSession({
              ...(parent ? { parentSession: parent } : {}),
              setup: async (sm) => {
                sm.appendCustomEntry(HANDOFF, { model: executor, plan: text, thinking: level });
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
          if (plan.executeLevel) setThinking(plan.executeLevel, ctx);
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

        // --keep already switched to the execution model; go back to the planner.
        if (fromPlan && plan) {
          try {
            await select(plan.planner, ctx);
            setThinking(plan.plannerLevel, ctx);
          } catch (restoreError) {
            ctx.ui.notify(String(restoreError), "error");
          }
        }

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

    if (event.toolName === "bash") {
      const command = typeof event.input.command === "string" ? event.input.command : "";
      const reason = bashDenial(command);

      if (reason) return { block: true, reason: `${mode} mode: ${reason}` };

      return;
    }

    if (!isSafe(event.toolName)) {
      return {
        block: true,
        reason: `${mode} mode: ${event.toolName} disabled`,
      };
    }
  });

  pi.on("before_agent_start", async (event, ctx) => {
    runOutcome = "completed";

    if (handoff === "failed") {
      ctx.abort();
      return;
    }

    // Check the new session's handoff once, after setup().
    if (handoff === "pending") {
      handoff = "ready";

      const branch = ctx.sessionManager.getBranch();
      let target: string | undefined;
      let handoffThinking: Level | undefined;

      for (let i = branch.length - 1; i >= 0; i--) {
        const entry = branch[i];
        if (entry.type !== "custom") continue;

        if (entry.customType === HANDOFF_DONE) break;

        if (entry.customType === HANDOFF) {
          const data = entry.data;

          if (typeof data === "string") target = data;

          if (data !== null && typeof data === "object" && !Array.isArray(data)) {
            const payload = data as { model?: string; plan?: string; thinking?: string };

            target = String(payload.model ?? "");
            handoffPlan = String(payload.plan ?? "");
            handoffThinking = parseThinking(String(payload.thinking ?? ""));
          }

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
        savedPlan = handoffPlan;
        status(ctx);

        try {
          const executor = (await ctx.modelRegistry.getAvailable()).find(
            (model) => modelId(model) === target,
          );

          if (!executor) {
            throw new Error(`Execution model not found: ${target}`);
          }

          await select(executor, ctx);
          if (handoffThinking) setThinking(handoffThinking, ctx);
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

    if (mode === "plan" && plan) {
      const text = planText(ctx);
      if (text) savedPlan = text;
    }

    // The plan is already in the conversation (plan history or the /apply kickoff
    // message), so repeat it in the system prompt only once compaction may have
    // summarized it away.
    if ((mode === "plan" || mode === "apply") && savedPlan && compacted(ctx)) {
      event.systemPromptOptions.sections[PLAN_SECTION] =
        `Approved plan. The conversation was compacted; this plan stays authoritative:\n\n${savedPlan}`;
    } else delete event.systemPromptOptions.sections[PLAN_SECTION];
  });

  pi.on("agent_before_settle", (event) => {
    runOutcome = event.outcome;
  });

  pi.on("agent_settled", async (event, ctx) => {
    if (mode !== "apply") return;

    // The run did not complete (provider error, overflow abort, Escape): keep
    // Apply mode and the saved plan so a continuation still sees <plan>.
    if (event.aborted || runOutcome !== "completed") return;

    if (!applyPlan) {
      mode = "chat";
      readOnly();
      status(ctx);
      ctx.ui.notify(`Back to ${MODE.chat.label} mode`, "info");
      return;
    }

    try {
      await restore(ctx);
    } catch (error) {
      ctx.ui.notify(String(error), "error");
    }

    reset(ctx);
    applyPlan = false;
  });

  pi.on("model_select", (_event, ctx) => status(ctx));

  pi.on("thinking_level_select", (_event, ctx) => status(ctx));

  pi.on("session_shutdown", (_event, ctx) => reset(ctx));

  pi.on("session_start", (_event, ctx) => {
    completionContext = ctx;
    handoff = "pending";
    handoffPlan = "";
    reset(ctx);
  });
}
