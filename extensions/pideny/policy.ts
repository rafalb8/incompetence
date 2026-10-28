import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

export const CONFIG = ".pideny";

export type Rule = {
  deny: boolean;
  kind: "tool" | "file";
  name: string;
  args?: string;
  label: string;
  source: string;
};

const patterns = new Map<string, RegExp>();

function glob(pattern: string, paths = false): RegExp {
  const key = `${paths ? "path" : "tool"}:${pattern}`;
  const cached = patterns.get(key);
  if (cached) return cached;

  let source = "^";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "*") {
      if (pattern[i + 1] === "*") {
        i++;
        if (paths && pattern[i + 1] === "/") {
          i++;
          source += "(?:.*/)?";
        } else {
          source += ".*";
        }
      } else {
        source += paths ? "[^/]*" : ".*";
      }
    } else if (c === "?") {
      source += paths ? "[^/]" : ".";
    } else {
      source += /[\\^$+.()|{}\[\]]/.test(c) ? `\\${c}` : c;
    }
  }

  const compiled = new RegExp(source + "$");
  patterns.set(key, compiled);
  return compiled;
}

export function parseRules(content: string, source = CONFIG): Rule[] {
  const rules: Rule[] = [];
  for (const [index, raw] of content.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;

    const deny = !line.startsWith("!");
    const spec = deny ? line : line.slice(1);
    const invalid = () =>
      new Error(`${source}:${index + 1}: invalid rule ${line}`);
    if (!spec || spec.startsWith("!")) throw invalid();

    if (spec.startsWith("file:")) {
      const name = spec.slice(5);
      if (!name) throw invalid();
      rules.push({ deny, kind: "file", name, label: line, source });
      continue;
    }

    const colon = spec.indexOf(":");
    const name = colon < 0 ? spec : spec.slice(0, colon);
    const args = colon < 0 ? undefined : spec.slice(colon + 1).trim();
    if (!/^[\w*-]+$/.test(name) || args === "") throw invalid();
    rules.push({ deny, kind: "tool", name, args, label: line, source });
  }
  return rules;
}

function readRules(file: string): Rule[] {
  try {
    return parseRules(readFileSync(file, "utf8"), file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export function loadRules(cwd: string, agentDir: string): Rule[] {
  return [path.join(agentDir, CONFIG), path.join(cwd, CONFIG)].flatMap(
    readRules,
  );
}

export function resolveFile(file: string, cwd: string): string {
  return path.resolve(
    cwd,
    file.startsWith("~/") ? path.join(homedir(), file.slice(2)) : file,
  );
}

// Resolve symlinks, including when the final file doesn't exist yet.
function canonical(file: string): string {
  let parent = file;
  const rest: string[] = [];
  while (!existsSync(parent)) {
    const next = path.dirname(parent);
    if (next === parent) break;
    rest.unshift(path.basename(parent));
    parent = next;
  }
  try {
    return path.join(realpathSync(parent), ...rest);
  } catch {
    return file;
  }
}

export function isPolicyFile(
  file: string,
  cwd: string,
  agentDir: string,
): boolean {
  if (path.basename(file) === CONFIG) return true;
  const target = canonical(file);
  return [path.join(agentDir, CONFIG), path.join(cwd, CONFIG)].some(
    (config) => target === canonical(config),
  );
}

function pathMatches(pattern: string, file: string, cwd: string): boolean {
  const relative = path.relative(cwd, file).split(path.sep).join("/");
  const p = pattern.replaceAll("\\", "/").replace(/^\//, "");

  if (p.endsWith("/")) {
    const dir = p.slice(0, -1);
    return dir.includes("/")
      ? relative === dir || relative.startsWith(dir + "/")
      : relative.split("/").some((part) => glob(dir, true).test(part));
  }
  if (p.endsWith("/**") && relative === p.slice(0, -3)) return true;
  return glob(p, true).test(p.includes("/") ? relative : path.basename(file));
}

function commandMatches(pattern: string, command: string): boolean {
  if (pattern === "*") return true;
  if (!/[?*]/.test(pattern)) {
    return command === pattern || command.startsWith(pattern + " ");
  }
  // A wildcard rule also accepts additional command arguments.
  return glob(pattern + "*", false).test(command);
}

export function toolDenial(
  rules: Rule[],
  tool: string,
  command?: string,
  file?: string,
  cwd?: string,
): Rule | undefined {
  let denied: Rule | undefined;
  for (const rule of rules) {
    if (rule.kind !== "tool" || !glob(rule.name).test(tool)) continue;
    if (
      rule.args !== undefined &&
      !(file && cwd
        ? pathMatches(rule.args, file, cwd)
        : command !== undefined && commandMatches(rule.args, command))
    )
      continue;
    denied = rule.deny ? rule : undefined;
  }
  return denied;
}

export function fileDenial(
  rules: Rule[],
  file: string,
  cwd: string,
): Rule | undefined {
  const check = (target: string): Rule | undefined => {
    let denied: Rule | undefined;
    for (const rule of rules) {
      if (rule.kind === "file" && pathMatches(rule.name, target, cwd)) {
        denied = rule.deny ? rule : undefined;
      }
    }
    return denied;
  };
  // Both the requested path and symlink target must be allowed.
  return check(file) || check(canonical(file));
}

// PowerShell argument rules cannot be enforced with the Bash parser.
export function hasArgumentRules(rules: Rule[], tool: string): boolean {
  return rules.some(
    (rule) =>
      rule.kind === "tool" &&
      rule.args !== undefined &&
      glob(rule.name).test(tool),
  );
}
