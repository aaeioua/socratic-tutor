# Ollama

Under OpenRouter in Settings, the Learner sees how to run Ollama beside the app, which the app then finds by itself. Or they enter the address of one that already runs on their computer, which is checked at once and goes before the one beside the app. Then the lists of models for the three jobs have those that are installed there, with their levels of effort if they have any. Only models that read images are offered for reading pages, and there the Learner can also choose none. The Learner can change how much context the models get.

## Sub-features

- `ollama-how` says how to run it beside the app.
- `ollama-beside` uses the one beside the app, and says how to get a model for it.
- `ollama-refused` says why an address isn't taken, and what to do.
- `ollama-address` takes an address, and says that no job uses it yet.
- `ollama-models` offers what is installed there for each job.
- `ollama-none` has no model read pages.
- `ollama-reply` answers with a model there.
- `ollama-too-long` says how much a message needs that doesn't fit, and it can be sent again with more context.
- `ollama-removed` removes the address, and says at the top of the page what is missing.

## How to get to it (user POV)

- Choose `Settings` at the bottom of the left column, on any page, and go down to `Ollama`.
- Open a Project, and choose `Project settings`, for the models of that one.

## Driving it with verify.mjs

Preconditions:

- The models are as in a new install, and there is no address, as after `up` and at the end of this file.

- **How to run it beside the app.** Run `$V open /settings`, `$V wait "Beside the app (recommended)"`, `$V eval 'document.querySelector("main pre").scrollIntoView()'`, `$V proof ollama-how` and `$V look`. Prints `COMPOSE_PROFILES=ollama` and `compose up -d --force-recreate`. The picture shows the line and the command, each in a box, and the address of one on this computer below them.
- **Beside the app.** Run `$V beside app:11434`, `$V wait "Ollama runs beside the app."`, `$V eval 'document.querySelector("main pre").scrollIntoView({ block: "center" })'`, `$V proof ollama-beside` and `$V look`. Prints `compose exec ollama ollama pull MODEL` and `button "Use another Ollama"`. The picture shows the command in a box.
- **Not there any more.** Run `$V pick "Model for tutoring" "seer:4b"`, `sleep 2`, `$V beside`, `$V wait "The app has no Ollama any more."`, `$V proof ollama-gone` and `$V look`. Prints `link "Open Models"`. The picture shows the line at the top.
- **Claude tutors again.** Run `$V pick "Model for tutoring" "Sonnet 5.6"` and `$V gone "The app has no Ollama any more."`. The line is gone.
- **Nobody there.** Run `$V open /settings`, `$V wait "Ollama's address"`, `$V look`, `$V fill "Ollama's address" nobody:11434`, `$V click button "Connect"`, `$V wait "The app can't reach Ollama at nobody:11434." 20`, `$V proof ollama-refused` and `$V look`. Prints `OLLAMA_HOST` and `no password`. The picture shows the reason in red under the box, and what to do about it.
- **The address.** Run `$V fill "Ollama's address" app:11434`, `$V click button "Connect"`, `$V wait "No job uses it yet. Above, choose one of its models for a job."`, `$V proof ollama-address` and `$V look`. Prints `Ollama is at app:11434.` and `textbox "Context, in tokens" aria-invalid=false value="32768"`. The picture shows the address with two buttons, and the context under it.
- **A model for tutoring.** Run `$V pick "Model for tutoring" "thinker:20b (Ollama)"`, `$V wait "This model can't read images"`, `$V proof ollama-models` and `$V look`. Prints `combobox "Model for tutoring" value="thinker:20b (Ollama)"` and `combobox "Effort for tutoring" value="Low"`.
- **For pages.** Run `$V eval '[...document.querySelector("select[aria-label=\"Model for reading pages\"]").options].map((one) => one.text).filter((one) => /Ollama|None/.test(one)).join(", ")'`. Prints `seer:4b (Ollama), None, use the text in the file`.
- **None for pages.** Run `$V pick "Model for reading pages" "None"`, `$V wait "With none, the app goes by the text in the file itself"`, `$V proof ollama-none` and `$V look`. Prints `combobox "Model for reading pages" value="None, use the text in the file"`. The picture shows no list of efforts for reading pages.
- **At a phone's width.** Run `$V resize 390 844`, `$V proof ollama-narrow` and `$V eval '[...document.querySelectorAll("main, main *")].filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1).length'`. Prints `0`. The picture shows the settings inside the window. Run `$V resize 1400 900` and `$V wait "New project"`. The left column is back.
- **A reply.** Run `$V project "On Ollama"`, `$V send "Hi" '["Hello."]'`, `$V reply "Hello."`, `$V finished`, `$V proof ollama-reply` and `$V rows messages`. Prints `"model": "thinker:20b@aa11bb22cc33"`. The picture shows the reply.
- **Too long.** Run `$V open /settings`, `$V wait "Ollama is at"`, `$V pick "Model for tutoring" "tiny:1b"`, `sleep 2`, `$V project "Too long"`, `$V send "Hi" '["Hello."]'`, `$V wait "The context has 2,048."`, `$V proof ollama-too-long` and `$V look`. Prints `This model takes no more` and `button "Send again"`. The picture shows the reason under the message.
- **Without the address.** Run `$V open /settings`, `$V wait "Ollama is at"`, `$V click button "Remove address"`, `$V wait "The app has no Ollama any more."`, `$V proof ollama-removed` and `$V look`. Prints `link "Open Models"` and `textbox "Ollama's address"`. The picture shows the line at the top, which says what to do.
- **Back to the start.** Run `$V pick "Model for tutoring" "Sonnet 5.6"`, `$V gone "The app has no Ollama any more."`, `$V pick "Model for reading pages" "Haiku 5.5"`, `$V gone "With none, the app goes by the text in the file itself"` and `$V look`. Prints `value="Sonnet 5.6"`, `value="Low"`, `value="Sonnet 5.6"`, `value="Low"`, `value="Haiku 5.5"` and `value="High"`.

## Gotchas

- Nothing here asks a real Ollama. `app:11434` is the stand-in in `tests/fakeOllama.ts`, which has a few made-up models and streams what `send` scripts.
- For a real one, have it listen on all addresses and enter `host.docker.internal:11434`. The one in `compose.yaml` isn't started here, whatever `.env` says.
