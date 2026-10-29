import type { ExtensionContext } from "@earendil-works/pi-coding-agent";

export type Model = NonNullable<ExtensionContext["model"]>;

export const modelId = (model: Model) => `${model.provider}/${model.id}`;

export async function availableModels(ctx: ExtensionContext): Promise<Model[]> {
  return ctx.scopedModels.length
    ? ctx.scopedModels.map(({ model }) => model)
    : ctx.modelRegistry.getAvailable();
}

export function resolveModel(query: string, models: Model[]): Model {
  const q = query.toLowerCase();

  for (const matches of [
    models.filter((model) => modelId(model).toLowerCase() === q),
    models.filter((model) => model.id.toLowerCase() === q),
    models.filter((model) =>
      [modelId(model), model.name ?? ""].some((name) =>
        name.toLowerCase().includes(q),
      ),
    ),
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

export function completeModels(prefix: string, models: Model[]) {
  const words = prefix.trim().split(/\s+/).filter(Boolean);
  const trailing = /\s$/.test(prefix);
  const position = trailing ? words.length : Math.max(0, words.length - 1);

  if (position > 1) return null;

  const query = (trailing ? "" : (words[position] ?? "")).toLowerCase();
  const previous = words.slice(0, position);

  return models
    .filter((model) =>
      [modelId(model), model.name ?? ""].some((name) =>
        name.toLowerCase().includes(query),
      ),
    )
    .slice(0, 20)
    .map((model) => ({
      value: [...previous, modelId(model)].join(" ") + " ",
      label: modelId(model),
      description: position ? "Execution model" : "Planning model",
    }));
}
