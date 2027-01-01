# OpenRouter

Under the three jobs in Settings, the Learner can enter a key from OpenRouter. It is checked at once, and after that only its last four characters show. Then a button has OpenRouter do all three jobs with the same Claude models, and each list of models has a search among the others that OpenRouter offers. Claude and OpenRouter can each do some of the jobs. With a key that has no credit, the button picks free models, and the app asks which of those may train on what the Learner sends.

## Sub-features

- `openrouter-refused` says why a key isn't taken.
- `openrouter-key` takes a key, shows its end, and advises a spending limit if it has none.
- `openrouter-cap` shows how much of its spending limit a key has used.
- `openrouter-busy` says that the model is busy, and then why there is no reply.
- `openrouter-all` has OpenRouter or Claude do all three jobs.
- `openrouter-project` does the same for one Project.
- `openrouter-find` finds a model by its name or maker.
- `openrouter-reply` answers with it.
- `openrouter-free` picks free models for a key without credit, and asks which may train.
- `openrouter-few` shows how many free requests are left today.
- `openrouter-removed` removes the key, and says at the top of the page what is missing.

## How to get to it (user POV)

- Choose `Settings` at the bottom of the left column, on any page, and go down to `OpenRouter`.
- Open a Project, and choose `Project settings`, for the models of that one.

## Driving it with verify.mjs

Preconditions:

- The models are as in a new install, and there is no key, as after `up` and at the end of this file.

- **A wrong key.** Run `$V open /settings`, `$V wait "Make a key on OpenRouter"`, `$V fill "OpenRouter key" sk-or-v1-somebody-elses-key`, `$V click button "Save key"`, `$V wait "OpenRouter doesn't know this key."` and `$V proof openrouter-refused`. The picture shows the reason in red under the box, and no key that can be read.
- **A key without a limit.** Run `$V fill "OpenRouter key" sk-or-v1-planted-key-without-a-cap-9b2c`, `$V click button "Save key"`, `$V wait "This key has no spending limit."`, `$V proof openrouter-key` and `$V look`. Prints `9b2c`, `No job uses it yet` and `link "Set a limit on OpenRouter"`. Prints no `planted`.
- **One with a limit in its place.** Run `$V click button "Replace key"`, `$V fill "OpenRouter key" sk-or-v1-planted-key-with-a-cap-7f3a`, `$V click button "Save key"`, `$V gone "This key has no spending limit."`, `$V wait "used this month."`, `$V proof openrouter-cap` and `$V look`. Prints `7f3a`. The picture shows the use under the end of the key.
- **All three jobs.** Run `$V click button "Use OpenRouter for all three jobs"`, `$V gone "Use OpenRouter for all three jobs"`, `$V proof openrouter-all` and `$V look`. Prints `value="Sonnet 5.6 (OpenRouter)"`, `value="Low"`, `value="Sonnet 5.6 (OpenRouter)"`, `value="Low"`, `value="Haiku 5.5 (OpenRouter)"` and `value="High"`. The picture shows a button that gives the jobs back to Claude.
- **Another model.** Run `$V pick "Model for tutoring" "Find one"`, `$V fill "A model on OpenRouter for tutoring" glm`, `$V gone "Plain: Seer"`, `$V proof openrouter-find`, `$V click text "Z.ai: GLM 5.3"`, `$V wait "This model can't read images"` and `$V look`. Prints `combobox "Model for tutoring" value="z-ai/glm-5.3"`. The picture shows GLM 5.3 and its free version, in a box under the job.
- **At a phone's width.** Run `$V resize 390 844`, `$V open /settings`, `$V wait "Your key ends in"`, `$V pick "Model for reading pages" "Find one"`, `$V wait "Plain: Seer"`, `$V proof openrouter-narrow` and `$V eval '[...document.querySelectorAll("main, main *")].filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1).length'`. Prints `0`. The picture shows the search inside the window. Run `$V resize 1400 900` and `$V wait "New project"`. The left column is back.
- **A reply.** Run `$V project "On OpenRouter"`, `$V send "Hi" '["Hello."]'`, `$V reply "Hello."`, `$V finished` and `$V rows messages`. Prints `"model": "z-ai/glm-5.3-20260816"`.
- **A busy model.** Run `$V send "Busy" '{"status":503,"error":{"message":"No provider"}}'`, `$V wait "The model is busy or unavailable on OpenRouter. Trying again…"`, `$V proof openrouter-busy`, `$V wait "Not answered. The model is busy or unavailable on OpenRouter."` and `$V look`. Prints `button "Send again"`. The picture shows the line under the message, and Stop in place of Send.
- **One Project on Claude.** Run `$V click link "Project settings"`, `$V click button "Use Claude Pro for all three jobs"`, `$V wait "Only for this project."`, `$V proof openrouter-project`, `$V look` and `$V eval 'document.body.innerText.includes("Use OpenRouter for all three jobs")'`. Prints `true`. The picture shows a button for OpenRouter, and tutoring on Claude for this Project alone.
- **Without the key.** Run `$V open /settings`, `$V wait "Your key ends in"`, `$V click button "Remove key…"`, `$V click button "Remove key"`, `$V wait "Make a key on OpenRouter"`, `$V open /`, `$V wait "The app has no OpenRouter key."`, `$V proof openrouter-removed` and `$V look`. Prints `link "Open Models"`. The picture shows the line at the top, which says where to enter one.
- **No credit.** Run `$V open /settings`, `$V click button "Use Claude Pro for all three jobs"`, `$V gone "The app has no OpenRouter key."`, `$V fill "OpenRouter key" sk-or-v1-planted-key-without-credit-4e1d`, `$V click button "Save key"`, `$V wait "9 of 50 free requests left today."`, `$V click button "Use OpenRouter for all three jobs"`, `$V wait "Not allowed to train, which they accept: z-ai/glm-5.3."`, `$V proof openrouter-free` and `$V look`. Prints `combobox "Model for tutoring" value="Free models (OpenRouter)"`, `button "Allow particle-ai/particle-1 to train"` and `button "Don't use particle-ai/particle-1"`. The picture shows no list of efforts, and what training means for the Learner's messages and book.
- **Yes to one, no to another.** Run `$V click button "Allow particle-ai/particle-1 to train"`, `$V wait "particle-ai/particle-1: may train"`, `$V click button "Don't use nvidia/nemotron-3-ultra-550b-a55b"`, `$V wait "nvidia/nemotron-3-ultra-550b-a55b: not used"`, `$V resize 390 844`, `$V proof openrouter-training-narrow` and `$V eval '[...document.querySelectorAll("main, main *")].filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1).length'`. Prints `0`. The picture shows both answers, each with a button that changes it. Run `$V resize 1400 900` and `$V wait "New project"`. The left column is back.
- **A reply for nothing.** Run `$V project "For nothing"`, `$V wait "9 free requests left today."`, `$V send "Hi" '["Hello."]'`, `$V reply "Hello."`, `$V finished`, `$V proof openrouter-few` and `$V rows messages`. Prints `"model": "particle-ai/particle-1-20261201"`. The picture shows the line above the message box.
- **Without that key.** Run `$V open /settings`, `$V wait "Your key ends in"`, `$V click button "Remove key…"`, `$V click button "Remove key"`, `$V wait "The app has no OpenRouter key."` and `$V look`. Prints `textbox "OpenRouter key"`.
- **Back to the start.** Run `$V open /settings`, `$V click button "Use Claude Pro for all three jobs"`, `$V gone "The app has no OpenRouter key."` and `$V look`. Prints `value="Sonnet 5.6"`, `value="Low"`, `value="Sonnet 5.6"`, `value="Low"`, `value="Haiku 5.5"` and `value="High"`.

## Gotchas

- Nothing here goes to OpenRouter. `up` sets Convex's variable `OPENROUTER_URL` to the stand-in in `tests/fakeOpenRouter.ts`, which knows only the three keys above and lists a few models. It streams what `send` scripts, as the scripted model does.
- A key that is pasted is checked at once. `fill` doesn't paste as the Learner would, so these steps press `Save key`.
- A key is never in a table: `$V rows settings` shows only its limit and what was left of it when the app last looked.
- The stand-in's spending limit is never nearly used up, and its free requests stay at 9, so nothing here shows what a Thread then says. `convex/freeModels.test.ts` covers the free requests. `convex/openRouter.test.ts` covers the spending limit.
