/** Tools whose success changes files, so earlier identical calls may now return something new. */
export const MUTATING = new Set(["edit", "write"]);

export const DEFAULT_MAX = 3;
const WINDOW = 8;
const STOP_AFTER = 3;

/** Repeats allowed from `PI_LOOP_MAX` (the Nth identical call is blocked); 0 disables the guard. */
export function limit(env: Record<string, string | undefined>): number {
  const raw = env.PI_LOOP_MAX?.trim();

  if (!raw) return DEFAULT_MAX;
  if (raw === "0") return 0;

  const value = Number(raw);

  return Number.isInteger(value) && value >= 2 ? value : DEFAULT_MAX;
}

/** JSON with sorted keys, so the same arguments in a different order compare equal. */
export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;

  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;

    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable(record[key])}`)
      .join(",")}}`;
  }

  return JSON.stringify(value) ?? "null";
}

export function createGuard() {
  let recent: string[] = [];
  const blocked = new Map<string, number>();

  const reset = () => {
    recent = [];
    blocked.clear();
  };

  /** Returns a block reason when this call repeats too often, otherwise undefined. */
  function check(tool: string, input: unknown, max: number): string | undefined {
    if (MUTATING.has(tool)) {
      reset();
      return undefined;
    }

    if (!max) return undefined;

    const key = `${tool} ${stable(input)}`;
    const seen = recent.filter((entry) => entry === key).length;

    recent.push(key);
    if (recent.length > WINDOW) recent.shift();

    if (seen + 1 < max) return undefined;

    const strikes = (blocked.get(key) ?? 0) + 1;

    blocked.set(key, strikes);

    if (strikes >= STOP_AFTER) {
      return `Blocked again: you keep repeating the same ${tool} call. Stop and tell the user what is stuck instead of retrying.`;
    }

    return `Blocked: this exact ${tool} call was already made ${seen} times with no file edit in between, so it returns the same result. Change the arguments (for example offset/limit or a narrower pattern) or try a different approach.`;
  }

  return { check, reset };
}
