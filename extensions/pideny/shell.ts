import path from "node:path";

// Redirections that cannot write files or change what runs: fd duplication
// (`2>&1`) and output discarded to /dev/null. Stripped before lexing, so they
// are also removed inside quotes; that only affects rules matching such text.
const HARMLESS_REDIRECT = /(^|\s)(?:[12]>&[12]|[12&]?>{1,2}\s*\/dev\/null)(?=\s|$|[;&|])/g;

// Basic shell-command recognition, deliberately not a Bash interpreter.
export function shellCommands(raw: string): {
  commands: string[];
  uncertain: boolean;
} {
  const input = raw.replace(HARMLESS_REDIRECT, "$1 ");
  const groups: string[][] = [];
  let words: string[] = [];
  let word = "";
  let started = false;
  let quote: "'" | '"' | "" = "";
  let uncertain = false;

  const flush = () => {
    if (started) words.push(word);
    word = "";
    started = false;
  };
  const end = () => {
    flush();
    if (words.length) groups.push(words);
    words = [];
  };

  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quote) {
      if (c === quote) {
        quote = "";
      } else if (c === "\\" && quote === '"' && i + 1 < input.length) {
        word += input[++i];
        started = true;
      } else {
        if (quote === '"' && (c === "$" || c === "`")) uncertain = true;
        word += c;
        started = true;
      }
      continue;
    }

    if (c === "'" || c === '"') {
      quote = c;
      started = true;
    } else if (c === "\\") {
      if (input[i + 1] === "\n") i++;
      else if (i + 1 < input.length) {
        word += input[++i];
        started = true;
      } else uncertain = true;
    } else if (c === "#" && !started) {
      while (i < input.length && input[i] !== "\n") i++;
      end();
    } else if (/[ \t\r]/.test(c)) {
      flush();
    } else if (/[\n;|&]/.test(c)) {
      if (c === "&" && input[i + 1] !== "&") uncertain = true;
      if ((c === "&" || c === "|") && input[i + 1] === c) i++;
      end();
    } else {
      if (/[`$(){}<>]/.test(c)) uncertain = true;
      word += c;
      started = true;
    }
  }

  if (quote) uncertain = true;
  end();

  const commands: string[] = [];

  for (const parts of groups) {
    const words = unwrap(parts);

    commands.push(words.join(" "));

    // `sh -c "rm x"` and `eval "rm x"` run a script: check what it runs too.
    const script = embeddedScript(words);

    if (script !== undefined) {
      const inner = shellCommands(script);

      commands.push(...inner.commands);
      if (inner.uncertain) uncertain = true;
    }
  }

  return { commands, uncertain };
}

const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "ash"]);
const RUN_AS_OPTIONS = new Set(["-u", "-g", "-h", "-p", "-C", "-D", "-R", "-r", "-t", "-U", "-T"]);
const XARGS_OPTIONS = new Set([
  "-I", "-n", "-P", "-s", "-L", "-d", "-E", "-a", "-J",
  "--max-args", "--max-procs", "--delimiter", "--arg-file",
]);

function embeddedScript(words: string[]): string | undefined {
  const [command = "", ...args] = words;

  if (command === "eval") return args.join(" ") || undefined;
  if (!SHELLS.has(command)) return undefined;

  const at = args.findIndex((arg) => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(arg));

  return at >= 0 ? args[at + 1] : undefined;
}

function unwrap(original: string[]): string[] {
  let words = [...original];
  while (words.length) {
    while (words.length && /^[a-zA-Z_][\w]*=/.test(words[0])) words.shift();
    if (!words.length) break;
    const command = path.basename(words[0]);

    if (command === "timeout") {
      let i = 1;
      while (i < words.length && words[i].startsWith("-")) {
        const option = words[i];
        if (option === "--") {
          i++;
          break;
        }
        if (["-k", "--kill-after", "-s", "--signal"].includes(option)) i += 2;
        else if (
          ["--foreground", "--preserve-status"].includes(option) ||
          /^--(?:kill-after|signal)=/.test(option)
        )
          i++;
        else return words;
      }
      if (!/^\d+(?:\.\d+)?[smhd]?$/.test(words[i] ?? "")) return words;
      words = words.slice(i + 1);
    } else if (command === "env") {
      let i = 1;
      while (i < words.length) {
        const option = words[i];
        if (option === "--") {
          i++;
          break;
        }
        if (["-u", "--unset", "-C", "--chdir"].includes(option)) i += 2;
        else if (
          ["-i", "-0"].includes(option) ||
          /^--(?:unset|chdir)=/.test(option) ||
          /^[a-zA-Z_][\w]*=/.test(option)
        )
          i++;
        else break;
      }
      words = words.slice(i);
    } else if (command === "nice") {
      let i = 1;
      if (["-n", "--adjustment"].includes(words[i])) i += 2;
      else if (/^(?:-\d+|--adjustment=)/.test(words[i] ?? "")) i++;
      if (words[i] === "--") i++;
      words = words.slice(i);
    } else if (command === "command" || command === "time") {
      let i = 1;
      while (words[i] === "-p") i++;
      if (words[i] === "--") i++;
      words = words.slice(i);
    } else if (command === "sudo" || command === "doas") {
      let i = 1;
      while (i < words.length && words[i].startsWith("-")) {
        const option = words[i++];
        if (option === "--") break;
        if (RUN_AS_OPTIONS.has(option)) i++;
      }
      words = words.slice(i);
    } else if (command === "nohup" || command === "exec" || command === "builtin") {
      words = words.slice(words[1] === "--" ? 2 : 1);
    } else if (command === "xargs") {
      let i = 1;
      while (i < words.length && words[i].startsWith("-")) {
        const option = words[i++];
        if (option === "--") break;
        if (XARGS_OPTIONS.has(option)) i++;
      }
      if (i >= words.length) break; // bare xargs runs echo
      words = words.slice(i);
    } else {
      break;
    }
  }
  if (words.length) words[0] = path.basename(words[0]);
  return words;
}
