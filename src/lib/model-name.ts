/** What the Learner sees for a model's exact name: "Sonnet 5.6" for claude-sonnet-5-6. One of another form stays as it is. */
export function modelName(model: string) {
  const [, family, version, rest] = /^claude-([a-z]+)-(\d+(?:-\d{1,2})?)(?!\d)(.*)$/.exec(model) ?? [];
  if (!family || !version) return model;
  return `${family.charAt(0).toUpperCase()}${family.slice(1)} ${version.replace("-", ".")}${rest && ` (${rest.replace(/^-/, "")})`}`;
}
