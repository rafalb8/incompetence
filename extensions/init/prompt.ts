/** Guidance Pi uses while authoring AGENTS.md; scoped to the /init run. */
export const SECTION = "agents_md";

export const GUIDANCE = `
When creating or improving AGENTS.md:
- Include only project-specific facts you verified by inspection: build and test commands, entry points, layout, conventions, generated or read-only paths.
- Prefer exact commands, paths, and names over prose. Never guess or restate general coding advice.
- Do not duplicate guidance already present in other context files.
- Keep the file under 40 lines: it is sent on every turn, so each line costs context. Make the smallest edit that adds real value.
`.trim();

export const task = (root: string, target: string, existing: boolean) =>
  (existing
    ? [
        `Read ${JSON.stringify(target)} and inspect the repository.`,
        "Improve only missing, incorrect, or outdated project-specific guidance.",
        "Preserve useful existing instructions and make minimal edits.",
        "Do not rewrite or shorten the file merely to meet a length target.",
        "If nothing needs improvement, leave it unchanged.",
      ]
    : [
        `Inspect the repository rooted at ${JSON.stringify(root)}.`,
        `Create ${JSON.stringify(target)} only if useful project-specific guidance is established.`,
        "Check that the target does not exist before writing.",
        "Otherwise, report that no file was needed.",
      ]
  ).join("\n");
