# Test a model

Settings, at its tab "Models", tells whether the model for tutoring can be trusted to judge answers. Choosing one, or its effort, sends it one wrong answer by itself, and the page says how long that took, whether it was judged rightly and whether the reply format held. "Test this model" sends 12 answers, 8 wrong and 4 right, and reports what the model made of them. Each mistake is shown by its question, and opens to the answer and what the model said. Two or more wrong answers passed bring a warning. A test can be stopped, and the last result of each model and effort is kept with its date. None of it reaches a Thread or a Concept.

## Sub-features

- `test-a-model-chosen` tries a model that was just chosen.
- `test-a-model-failed` warns if that one answer shows something wrong.
- `test-a-model-running` shows how far the long test is, and stops it.
- `test-a-model-result` reports a model that passes wrong answers.
- `test-a-model-narrow` fits a phone's width.

## How to get to it (user POV)

- Choose `Settings` at the bottom of the left column, on any page. It is under "Tutoring".
- A Project that has its own model for tutoring has the same in its `Project settings`.

## Driving it with verify.mjs

Preconditions:

- The models are as in a new install, as they are after `up` and at the end of this file.

- **What it will take.** Run `$V open /settings`, `$V wait "8 wrong and 4 right"` and `$V look`. Prints `button "Test this model"`. Prints no `was tried with one wrong answer`.
- **A model is chosen.** Run `$V pick "Model for tutoring" "Opus"`, `$V wait "Opus 5.6 at low effort judged one wrong answer rightly in 1 second, and the reply format held."` and `$V proof test-a-model-chosen`. The picture shows that line under the model for tutoring.
- **One that takes the wrong answer for right.** Run `$V pick "Model for tutoring" "text-only"`, `$V wait "It took the answer for right."`, `$V wait "It stays chosen."`, `$V proof test-a-model-failed` and `$V look`. Prints `combobox "Model for tutoring" value="text-only"`. The picture shows the warning in red, with a button to try again.
- **Stopped partway.** Run `$V click button "Test this model"`, `$V wait "2 of 12 answers judged"`, `$V proof test-a-model-running`, `$V click button "Stop the test"`, `$V wait "You stopped this test after"` and `$V gone "answers judged"`. The picture shows how far the test is, with a button to stop it.
- **All of it.** Run `$V click button "Test this model"`, `$V wait "answers judged"`, `$V gone "You stopped this test after"`, `$V wait "It took 8 wrong answers for right"`, `$V proof test-a-model-result` and `$V look`. Prints `8 of 8`, `0 of 4` and `0 of 12`. The picture shows the four numbers, the warning and a line for each mistake.
- **At a phone's width.** Run `$V resize 390 844`, `$V open /settings`, `$V wait "It took 8 wrong answers for right"`, `$V eval 'document.querySelector("section[aria-label^=Test] details summary").click()'`, `$V wait "What the model said"`, `$V eval 'document.querySelector("section[aria-label^=Test] details").scrollIntoView()'`, `$V proof test-a-model-narrow` and `$V eval '[...document.querySelectorAll("main, main *")].filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1 && !one.matches(".katex-mathml")).length'`. Prints `0`. The picture shows an opened mistake with its question, the answer and the reply, inside the window.
- **Back to the start.** Run `$V resize 1400 900`, `$V open /settings`, `$V wait "Building the concept map"`, `$V pick "Model for tutoring" "Sonnet"`, `$V wait "Sonnet 5.6 at low effort judged one wrong answer rightly"`, `$V wait "Other tests"` and `$V look`. Prints `combobox "Model for tutoring" value="Sonnet 5.6"`.

## Gotchas

- Of the scripted models, `text-only` takes every answer for right, after a second. The others judge each rightly, at once.
- The whole of a stopped test may take a second or two to go, because the request that was under way still has to end.
