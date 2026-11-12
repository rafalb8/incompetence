# Pi Deny

Minimal Pi extension for Gitignore-style tool and file restrictions. No dependencies beyond Pi and Node.js.

## Examples

Deny individual commands:

```gitignore
bash:npm
bash:git commit
bash:git push
```

Deny every tool except a few commands:

```gitignore
*
!read
!grep
!find
!ls
!bash:git status
!bash:git fetch
```

Deny sensitive files, with an exception:

```gitignore
file:.env
file:.env.*
file:secrets/**
!file:.env.example
```

Allow file tools but restrict paths:

```gitignore
*
!read
!write
!edit
file:**
!file:README.md
!file:src/**
```

Override global rules within a project:

```gitignore
# Global .pideny:
bash:git *
file:.env

# Project .pideny (in a separate file):
!bash:git fetch
!file:.env
```

## Syntax

- `*` denies all tools; `!` allows a matching tool or path.
- `bash:git commit` matches that command and its arguments (not `git commitment`).
- `file:pattern` restricts path-aware tool calls such as `read`, `write`, and `edit` together.
- Denials include the source policy path (global or project) and matching rule.
- `*` and `**` are glob-style wildcards; `#` starts a comment line.
- Common shell wrappers (`timeout`, `env`, `nice`, `time`, `command`, `sudo`, `doas`, `nohup`, `exec`, `builtin`, `xargs`) are unwrapped before command matching; compound commands are checked component by component.
- The script given to `sh`/`bash`/`zsh`/`dash`/`ksh`/`ash` with `-c`, and the argument of `eval`, is parsed and checked as well; both the outer command and the inner commands are matched against your rules. Unquoted expansion inside such a script makes the command ambiguous.

## Limitations

- Configuration files named `.pideny` cannot be modified with direct `write` / `edit` calls. Shell commands directly referencing `.pideny` are blocked.
- Direct `file:` restrictions do **not** control arbitrary access through Bash or other processes.
- Bash command allowlists reject syntax the parser cannot confidently classify, including file redirection (`>`, `>>`, `<`; `2>&1` and output sent to `/dev/null` are tolerated), background execution (`&`), variable expansion (`$`), and command substitution. Ordinary pipes (`|`) and `;` are split and checked command by command.
- Command-specific PowerShell rules (`powershell:...` or patterns matching PowerShell) are unsupported and **deny PowerShell calls** rather than risk unsafe prefix matching. Whole-tool `powershell` and `!powershell` rules still work.
- `busybox`, `find -exec`, `su -c`, `python -c`, `node -e`, and scripts run from files are **not** unwrapped or inspected. Deny-only Bash policies can miss commands hidden behind such wrappers or behind expansion (for example, `python -c "import os; os.system('npm install')"` under `bash:npm`).
- In deny-only mode, ambiguous Bash syntax is not rejected solely for being ambiguous. Restrict Bash entirely and use narrow exceptions when you need stronger control.
- **This is an agent guardrail, not a security sandbox.** File restrictions do not constrain arbitrary shell filesystem access, and tools with unsupported path arguments are outside its guarantees.
