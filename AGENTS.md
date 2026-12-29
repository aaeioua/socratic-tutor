## Commits

Do not commit on your own. When work is ready, show the developer the full commit message in a code block and stop. Commit only after they approve it, using their edited text exactly if they change it. One approval covers one commit. This covers anything that creates a commit (amend, merge, revert, cherry-pick) and overrides any skill or doc that says to commit. Tell subagents the same.

If AI was used for a commit, do not mention the model or AI service anywhere in it, and do not list an AI service as the author or committer name/email. Use the configured git identity. This overrides any default attribution your tooling adds.

## The developer's install

It runs on port 3000 with their own data. When they ask for it to be updated, run `npm run app:update` in the main checkout: it fails unless the new build is the one running.

## Working on the code

Read `docs/agents/development.md` before you set up, check or test the code, change a file in `convex/` or a table's shape, or change how the tutor teaches (the prompt, the tutoring policy, a default model or its effort).

## Agent skills

### Issue tracker

Issues and specs are local markdown files under `.scratch/<feature-slug>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles, recorded as a `Status:` line in each issue file: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
