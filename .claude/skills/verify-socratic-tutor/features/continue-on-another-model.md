# Continue on another model

When the model for a job can't answer, a button beside what waits goes on with one of another provider that is set up. It names the model, and says so if that one costs money and the first didn't. After the press a line at the top says what was changed, with a button that changes it back. Nothing is switched without a press. If a Claude plan goes on with paid extra usage, a question at the top asks whether the app may use it.

## Sub-features

- `continue-none` has no button without another provider.
- `continue-other` names the model, and what it costs.
- `continue-done` sends the waiting message to it, and says what was changed.
- `continue-back` changes that back.
- `continue-work` does the same for a goal's map that waits.
- `continue-training` first asks about free models that may train.
- `extra-asks` asks whether paid extra usage may be used.
- `extra-no` holds the next message after a no, and `extra-settings` has the answer under Models, where it can be changed.

## How to get to it (user POV)

- Send a message when the model can't answer, and look under the message.
- Look at a Chapter, a goal, a Source or a whole book whose work waits for a model.
- Choose `Settings`, and go down to the end of `Models`, for the answer on paid extra usage.

## Driving it with verify.mjs

Preconditions:

- The models are as in a new install, and there is no key and no address of Ollama, as after `up`.
- A new Project is open. Run `$V project "Going on"`.

- **Nothing else is set up.** Run `$V send "Hi" '[{"message":"Your Claude allowance is used up."},"Hello from another."]'`, `$V wait "Not answered. Your Claude allowance is used up."`, `$V proof continue-none` and `$V look`. Prints `button "Send again"`. Prints no `Continue`.
- **With a key.** Run `$V open /settings`, `$V fill "OpenRouter key" sk-or-v1-planted-key-with-a-cap-7f3a`, `$V click button "Save key"`, `$V wait "used this month."`, `$V click link "Going on"`, `$V wait "which costs money"`, `$V proof continue-other` and `$V look`. Prints `button "Continue on Sonnet 5.6 (OpenRouter), which costs money"`. The picture shows that button beside Send again and Edit.
- **Going on.** Run `$V click button "Continue on Sonnet 5.6 (OpenRouter), which costs money"`, `$V reply "Hello from another."`, `$V finished`, `$V wait "Tutoring now uses Sonnet 5.6 (OpenRouter), in every project without a model of its own."`, `$V proof continue-done` and `$V rows messages`. Prints `"model": "anthropic/claude-sonnet-5.6-20261221"`. The picture shows the line at the top with two buttons, and the reply under the message.
- **At a phone's width.** Run `$V resize 390 844`, `$V proof continue-narrow` and `$V eval 'document.documentElement.scrollWidth > innerWidth'`. Prints `false`. The picture shows the line and its buttons, one under the other, inside the window. Run `$V resize 1400 900` and `$V wait "New thread"`. The left column is back.
- **Changing back.** Run `$V click button "Change back to Sonnet 5.6"`, `$V gone "Tutoring now uses"`, `$V send "And now?" '["Claude again."]'`, `$V reply "Claude again."`, `$V finished`, `$V proof continue-back` and `$V rows messages`. Prints `"model": "fake-1"`.
- **Work that waits.** Run `$V open /new`, `$V fill "What do you want to learn?" "Busy beavers"`, `$V click button "Start from this"`, `$V wait "which costs money"`, `$V proof continue-work`, `$V click button "Continue on Sonnet 5.6 (OpenRouter), which costs money"`, `$V wait "Building the concept map now uses Sonnet 5.6 (OpenRouter)"`, `$V wait "3 concepts for your goal are on your map."`, `$V proof continue-work-done`, `$V click button "Change back to Sonnet 5.6"` and `$V gone "Building the concept map now uses"`. The picture shows first the button beside Try again now, and in the second one the finished map under the line at the top.
- **Free models.** Run `$V open /settings`, `$V click button "Replace key"`, `$V fill "OpenRouter key" sk-or-v1-planted-key-without-credit-4e1d`, `$V click button "Save key"`, `$V wait "free requests left today."`, `$V click link "Going on"`, `$V send "Hi" '[{"message":"Claude is busy or unavailable."},"Hello."]'`, `$V click button "Continue on Free models (OpenRouter)"`, `$V wait "Nothing has been sent yet."`, `$V proof continue-training` and `$V look`. Prints `button "Allow training"` and `button "Don't use it"`. Prints no `now uses`. The picture shows one free model, and what training means, under the message.
- **Paid extra usage.** Run `$V open /settings`, `$V click button "Remove key…"`, `$V click button "Remove key"`, `$V wait "Make a key on OpenRouter"`, `$V click link "Going on"`, `$V click link "New thread"`, `$V send "Hi" '[{"extraUsage":{}},"Maybe charged."]'`, `$V reply "Maybe charged."`, `$V wait "One message may have been charged already."`, `$V proof extra-asks` and `$V look`. Prints `button "Use paid extra usage"` and `button "Don't use it"`. The picture shows the question at the top, with when the allowance resets.
- **A no.** Run `$V click button "Don't use it"`, `$V gone "One message may have been charged already."`, `$V send "More"`, `$V wait "you didn't allow paid extra usage."` and `$V proof extra-no`. The picture shows why the message waits, and when the allowance resets.
- **Another answer.** Run `$V open /settings`, `$V wait "You didn't allow paid extra usage until it returns."`, `$V proof extra-settings`, `$V click button "Use paid extra usage"`, `$V wait "You allowed paid extra usage until it returns."`, `$V click link "Going on"`, `$V click button "Send again"` and `$V reply "Go on."`. The message is answered.

## Gotchas

- OpenRouter and Ollama leave out the steps of a script that are Claude's problems, so one script has Claude fail and the next model answer.
- An answer on paid extra usage holds for five hours here, and the question doesn't come back before that. Take the instance down before running this file again.
- Nobody has seen a Claude plan report paid extra usage. `server/claudeProblems.test.ts` has the forms that the SDK's types allow.
- Run this file before [OpenRouter](openrouter.md), which answers the question about training. Here it stays unanswered. `convex/continuing.test.ts` covers both answers, and a Project with a model of its own.
