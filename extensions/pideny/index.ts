import {
  getAgentDir,
  type ExtensionAPI,
} from "@earendil-works/pi-coding-agent";
import {
  CONFIG,
  fileDenial,
  hasArgumentRules,
  isPolicyFile,
  loadRules,
  resolveFile,
  toolDenial,
  type Rule,
} from "./policy.ts";
import { shellCommands } from "./shell.ts";

type ToolCall = { toolName: string; input: Record<string, unknown> };
type Denied = { block: true; reason: string } | undefined;

const protectedWrite = new Set(["write", "edit"]);
const policyReference = /(^|[^\w.-])\.pideny(?=$|[^\w.-])/;

function check(
  call: ToolCall,
  rules: Rule[],
  cwd: string,
  agentDir: string,
): Denied {
  const { toolName, input } = call;
  const deny = (rule: Rule | string): Denied => ({
    block: true,
    reason:
      typeof rule === "string"
        ? `Denied by ${CONFIG}: ${rule}`
        : `Denied by ${rule.source}: ${rule.label}`,
  });
  const file =
    typeof input.path === "string" ? resolveFile(input.path, cwd) : undefined;

  if (
    file &&
    protectedWrite.has(toolName) &&
    isPolicyFile(file, cwd, agentDir)
  ) {
    return deny("protected configuration (write/edit)");
  }

  if (toolName === "bash" || toolName === "powershell") {
    const raw = typeof input.command === "string" ? input.command : "";
    if (policyReference.test(raw))
      return deny("protected configuration (shell)");

    if (toolName === "powershell") {
      // The Bash lexer cannot safely evaluate PowerShell command arguments.
      if (hasArgumentRules(rules, toolName)) {
        return deny(
          "command-specific PowerShell rules are unsupported; use whole-tool rules",
        );
      }
      const rule = toolDenial(rules, toolName);
      return rule ? deny(rule) : undefined;
    }

    const parsed = shellCommands(raw);
    // A broad denial plus command-specific exceptions is an allowlist.
    const strict =
      rules.some(
        (rule) =>
          rule.kind === "tool" &&
          !rule.deny &&
          rule.args !== undefined &&
          (rule.name === "bash" || rule.name === "*"),
      ) &&
      toolDenial(rules, "bash", "__pideny_unknown_command__") !== undefined;

    if (strict && (parsed.uncertain || !parsed.commands.length)) {
      return deny("ambiguous shell syntax in command allowlist");
    }

    if (!parsed.commands.length) {
      const rule = toolDenial(rules, toolName);
      return rule ? deny(rule) : undefined;
    }
    for (const command of parsed.commands) {
      const rule = toolDenial(rules, toolName, command);
      if (rule) return deny(rule);
    }
    return undefined;
  }

  const toolRule = toolDenial(rules, toolName, undefined, file, cwd);
  if (toolRule) return deny(toolRule);
  if (file && rules.some((rule) => rule.kind === "file")) {
    const fileRule = fileDenial(rules, file, cwd);
    if (fileRule) return deny(fileRule);
  }
  return undefined;
}

export default function (pi: ExtensionAPI) {
  const agentDir = getAgentDir();

  pi.on("tool_call", (event, ctx) => {
    try {
      return check(
        {
          toolName: event.toolName,
          input: event.input as Record<string, unknown>,
        },
        loadRules(ctx.cwd, agentDir),
        ctx.cwd,
        agentDir,
      );
    } catch (error) {
      // A broken configuration must never silently disable restrictions.
      return { block: true, reason: `Cannot read ${CONFIG}: ${String(error)}` };
    }
  });
}
