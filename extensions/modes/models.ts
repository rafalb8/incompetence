import type { ExtensionContext } from "@earendil-works/pi-coding-agent";

export type Model = NonNullable<ExtensionContext["model"]>;

export type Level = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

const LEVELS: Level[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

export const modelId = (model: Model) => `${model.provider}/${model.id}`;

export async function availableModels(ctx: ExtensionContext): Promise<Model[]> {
  return ctx.scopedModels.length
    ? ctx.scopedModels.map(({ model }) => model)
    : ctx.modelRegistry.getAvailable();
}

function fuzzy(query: string, models: Model[]) {
  return models.filter((model) =>
    [modelId(model), model.name ?? ""].some((name) =>
      name.toLowerCase().includes(query),
    ),
  );
}

export function resolveModel(query: string, models: Model[]): Model {
  const q = query.toLowerCase();

  for (const matches of [
    models.filter((model) => modelId(model).toLowerCase() === q),
    models.filter((model) => model.id.toLowerCase() === q),
    fuzzy(q, models),
  ]) {
    if (matches.length === 1) return matches[0];

    if (matches.length > 1) {
      throw new Error(
        `Ambiguous model "${query}": ${matches.slice(0, 8).map(modelId).join(", ")}`,
      );
    }
  }

  throw new Error(`Unknown model: ${query}`);
}

// Only a valid level suffix splits (Pi's `lastIndexOf(":")` rule), so ids with
// colons work: `qwen/qwen3-coder:exacto` stays one id, `...:exacto:high` sets a level.
export function parseToken(token: string): { query: string; level: Level | undefined } {
  const at = token.lastIndexOf(":");

  if (at < 0) return { query: token, level: undefined };

  const level = LEVELS.find((candidate) => candidate === token.slice(at + 1).toLowerCase());

  return level ? { query: token.slice(0, at), level } : { query: token, level: undefined };
}

export function parseThinking(value: string): Level | undefined {
  return LEVELS.find((level) => level === value);
}

export function completeModels(prefix: string, models: Model[]) {
  const words = prefix.trim().split(/\s+/).filter(Boolean);
  const trailing = /\s$/.test(prefix);
  const position = trailing ? words.length : Math.max(0, words.length - 1);

  if (position > 1) return null;

  const query = (trailing ? "" : (words[position] ?? "")).toLowerCase();
  const previous = words.slice(0, position);

  const matches = fuzzy(query, models)
    .slice(0, 20)
    .map((model) => ({
      value: [...previous, modelId(model)].join(" ") + " ",
      label: modelId(model),
      description: position ? "Execution model" : "Planning model",
    }));

  const at = query.lastIndexOf(":");

  if (at < 0) return matches;

  const wanted = query.slice(at + 1);
  const head = `${prefix.slice(0, prefix.length - query.length)}${query.slice(0, at)}`;

  const levels = LEVELS
    .filter((level) => level.startsWith(wanted))
    .map((level) => ({
      value: `${head}:${level} `,
      label: level,
      description: position ? "Execution thinking level" : "Planning thinking level",
    }));

  return [...matches, ...levels];
}
