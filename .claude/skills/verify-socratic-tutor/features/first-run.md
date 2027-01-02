# First run

In a new install, one page takes the place of the whole app until a provider is connected. The Learner picks OpenRouter, Ollama or Claude Pro and connects it there. The app then fills in the models for the three jobs, tries the one for tutoring with one answer, and offers to start. A downloaded Backup can be restored there instead.

## Sub-features

- `first-run-pick` offers the providers, and Claude Pro only where Claude Code is part of the install.
- `first-run-claude` shows the command that signs in, and goes on by itself after that.
- `first-run-openrouter` checks a key when it is pasted.
- `first-run-ollama` says how to run Ollama beside the app, or takes an address.
- `first-run-models` fills in the models, folded away, and shows how the short test went.
- `first-run-backup` restores a downloaded Backup.
- `first-run-over` leads to the New Project page, and doesn't show again.

## How to get to it (user POV)

- Open a new install in which Claude isn't signed in.

## Driving it with verify.mjs

Preconditions:

- The instance was started with `$V up --model claude`.
- The database is empty, and the first run isn't over, as after `up`.

- **The page.** Run `$V open /`, `$V wait "Connect a model to begin"`, `$V wait "Claude Pro"`, `$V gone "The app isn't signed in to Claude"` and `$V proof first-run-pick`. The picture shows the three providers, none of them picked, and no left column.
- **Claude Pro.** Run `$V click radio "Claude Pro"`, `$V wait "podman compose exec app claude-login"` and `$V proof first-run-claude`. The picture shows the command, and that the page goes on by itself.
- **OpenRouter.** Run `$V click radio "OpenRouter"`, `$V fill "OpenRouter key" nonsense`, `$V click button "Save key"`, `$V wait "This isn't an OpenRouter key."` and `$V proof first-run-openrouter`. The picture shows the reason in red under the box, and the link to where a key and its limit are made.
- **Ollama.** Run `$V click radio "Ollama"`, `$V wait "Beside the app (recommended)"`, `$V fill "Ollama's address" localhost:11434`, `$V click button "Connect"`, `$V wait "enter host.docker.internal:11434 instead."` and `$V proof first-run-ollama`. The picture shows both ways to run it.
- **A Backup, at a phone's width.** Run `$V resize 390 844`, `$V click text "I have a backup"`, `$V wait "Restore a downloaded backup"`, `$V proof first-run-narrow` and `$V eval '[...document.querySelectorAll("main, main *")].filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1).length'`. Prints `0`. The picture shows the button that chooses a file. Run `$V resize 1400 900` and `$V wait "I have a backup"`. The page is wide again.
- **Over.** Run `$V started`, `$V wait "What do you want to learn?"`, `$V open /` and `$V wait "What do you want to learn?"`. The New Project page shows, also when the app is opened again.

## Gotchas

- This runs the real `server/claude.ts`. The scripted model counts as signed in, so the first run never shows with it.
- A connected provider can't be driven here: a real key or sign-in is the developer's, and a made-up sign-in would be sent to Claude with the short test. `npm run test:browser -- --project firefox tests/browser/first-run.test.ts` goes through each provider with a stand-in, and restores a file.
- `$V started` ends the first run as `Start learning` does.
- Under Docker, the command on the page has `docker` in place of `podman`.
