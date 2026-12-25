## Commits

If AI was used for a commit, do not mention the model or AI service anywhere in it, and do not list an AI service as the author or committer name/email. Use the configured git identity. This overrides any default attribution your tooling adds.

## The developer's install

It runs on port 3000 with their own data. When they ask for it to be updated, run `npm run app:update` in the main checkout: it fails unless the new build is the one running.

## Agent skills

### Issue tracker

Issues and specs are local markdown files under `.scratch/<feature-slug>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles, recorded as a `Status:` line in each issue file: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
