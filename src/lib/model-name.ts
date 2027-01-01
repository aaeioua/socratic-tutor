import { FREE_MODELS } from "../../convex/freeModels";

/** What the Learner sees for a model's exact name: "Sonnet 5.6" for claude-sonnet-5-6, and the same with where it is for OpenRouter's. One of another form stays as it is. */
export function modelName(model: string): string {
  if (model === FREE_MODELS) return "Free models (OpenRouter)";
  const onOpenRouter = /^anthropic\/(claude-[a-z]+-\d+)(?:\.(\d+))?$/.exec(model);
  if (onOpenRouter) return `${modelName(onOpenRouter.slice(1).filter(Boolean).join("-"))} (OpenRouter)`;
  const [, family, version, rest] = /^claude-([a-z]+)-(\d+(?:-\d{1,2})?)(?!\d)(.*)$/.exec(model) ?? [];
  if (!family || !version) return model;
  return `${family.charAt(0).toUpperCase()}${family.slice(1)} ${version.replace("-", ".")}${rest && ` (${rest.replace(/^-/, "")})`}`;
}
