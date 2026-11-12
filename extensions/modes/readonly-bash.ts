import { shellCommands } from "../pideny/shell.ts";

// Read-only inspection commands allowed in plan/chat mode. Anything that can
// write, run configured programs, or follow arbitrary syntax is left out.
const GIT = new Set(["status", "diff", "log", "show", "ls-files", "rev-parse"]);
const PLAIN = new Set(["cat", "head", "tail", "wc", "ls"]);
const GIT_UNSAFE = /^(?:--output|--ext-diff|--open-files-in-pager)/;
const TAIL_FOLLOW = /^(?:-[a-zA-Z]*[fF]|--follow)/;

/** Returns a denial reason, or undefined when every command is read-only. */
export function bashDenial(command: string): string | undefined {
  const parsed = shellCommands(command);

  if (parsed.uncertain || !parsed.commands.length) {
    return "bash limited to simple read-only commands (no redirects, substitution, or background jobs)";
  }

  for (const line of parsed.commands) {
    const [name, ...args] = line.split(" ");

    if (name === "git") {
      // Reject global options (`git -c ...`) by requiring the subcommand first.
      if (!GIT.has(args[0] ?? "")) return `bash: git ${args[0] ?? ""} not allowed`;
      if (args.some((arg) => GIT_UNSAFE.test(arg))) return "bash: unsafe git option";
      continue;
    }

    if (!PLAIN.has(name)) return `bash: ${name || "command"} not allowed`;
    if (name === "tail" && args.some((arg) => TAIL_FOLLOW.test(arg))) {
      return "bash: tail -f not allowed";
    }
  }

  return undefined;
}
