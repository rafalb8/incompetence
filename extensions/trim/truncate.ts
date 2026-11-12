export type Mode = "head" | "headtail";

export const DEFAULT_MAX = 6000;
const MIN_MAX = 200;

/** Character budget from `PI_TRIM_MAX_CHARS`; 0 disables trimming. */
export function limit(env: Record<string, string | undefined>): number {
  const raw = env.PI_TRIM_MAX_CHARS?.trim();

  if (!raw) return DEFAULT_MAX;
  if (raw === "0") return 0;

  const value = Number(raw);

  return Number.isInteger(value) && value >= MIN_MAX ? value : DEFAULT_MAX;
}

const note = (omitted: number, max: number) =>
  `\n[... ${omitted} chars omitted; output limited to ${max} chars. Narrow the request (offset/limit, grep, head, tail). ...]\n`;

/** Cut at a line boundary when one is reasonably close, so lines are not split mid-way. */
function headPart(text: string, size: number) {
  const cut = text.slice(0, size);
  const newline = cut.lastIndexOf("\n");

  return newline > size / 2 ? cut.slice(0, newline) : cut;
}

function tailPart(text: string, size: number) {
  const cut = text.slice(text.length - size);
  const newline = cut.indexOf("\n");

  return newline >= 0 && newline < size / 2 ? cut.slice(newline + 1) : cut;
}

/**
 * Limits `text` to about `max` characters of content plus a short note.
 * `head` keeps the start; `headtail` keeps the start and the end, which suits
 * command output where errors and summaries come last.
 */
export function truncateText(text: string, max: number, mode: Mode): string {
  if (text.length <= max) return text;

  if (mode === "head") {
    const head = headPart(text, max);

    return head + note(text.length - head.length, max);
  }

  const head = headPart(text, Math.floor(max * 0.4));
  const tail = tailPart(text, max - Math.floor(max * 0.4));

  return head + note(text.length - head.length - tail.length, max) + tail;
}
