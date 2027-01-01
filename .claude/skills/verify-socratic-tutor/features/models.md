# Models

Settings opens at its tab "Models". It shows the model and the level of effort of each of the three jobs, for every Project: tutoring, building the Concept Map, and reading pages. A sentence says what each job covers. Each choice is saved when it is made. Changing the model puts the effort back to where the job starts, or leaves it to the model if that lacks the level. A model without levels shows none, and only models that read images can be chosen for reading pages.

## Sub-features

- `models-start` shows what a new install uses.
- `models-change` changes a model and its effort, which stay after a reload.
- `models-levels` offers only the levels that a model has.
- `models-photos` says which model reads photos if the one for tutoring can't.
- `models-one-reader` offers one model for reading a page again if both jobs have the same.
- `models-narrow` fits a phone's width.

## How to get to it (user POV)

- Choose `Settings` at the bottom of the left column, on any page.

## Driving it with verify.mjs

Preconditions:

- The models are as in a new install, as they are after `up` and at the end of this file.

- **What a new install uses.** Run `$V open /`, `$V click link "Settings"`, `$V wait "Building the concept map"`, `$V proof models-start` and `$V look`. Prints `combobox "Model for tutoring" value="Sonnet 5.6"`, `combobox "Effort for tutoring" value="Low"`, `combobox "Model for building the concept map" value="Sonnet 5.6"`, `combobox "Effort for building the concept map" value="Low"`, `combobox "Model for reading pages" value="Haiku 5.5"` and `combobox "Effort for reading pages" value="High"`. The picture shows the three jobs, each with a sentence, and its model and effort side by side.
- **Another model and effort.** Run `$V pick "Effort for tutoring" "Max"`, `$V pick "Model for tutoring" "Opus"`, `$V pick "Effort for reading pages" "Medium"`, `$V wait "Tutoring"`, `$V open /settings`, `$V wait "Building the concept map"` and `$V look`. Prints `combobox "Model for tutoring" value="Opus 5.6"`, `combobox "Effort for tutoring" value="Low"`, `combobox "Model for reading pages" value="Haiku 5.5"` and `combobox "Effort for reading pages" value="Medium"`.
- **A reply keeps both.** Run `$V project Kept`, `$V send "Hi" '["Hello."]'`, `$V reply "Hello."`, `$V finished` and `$V rows messages`. Prints `"effort": "low"`.
- **Levels that a model lacks.** Run `$V open /settings`, `$V wait "Building the concept map"`, `$V pick "Model for building the concept map" "only-medium"`, `$V pick "Model for tutoring" "text-only"`, `$V wait "This model can't read images, so the one for reading pages reads photos of your work: Haiku 5.5."`, `$V proof models-levels` and `$V look`. Prints `combobox "Effort for building the concept map" value="The model's own"`. The picture shows that Haiku 5.5 reads the photos.
- **No levels.** Run `$V pick "Model for building the concept map" "no-levels"`, `$V gone "The model's own"`, `$V proof models-none` and `$V look`. Prints no `Effort for building the concept map`. The picture shows that job with a model alone.
- **Only models that read images read pages.** Run `$V eval '[...document.querySelectorAll("select")].map((one) => [...one.options].some(({ text }) => text === "text-only")).join()'`. Prints `true,false,true,false,false`.
- **At a phone's width.** Run `$V resize 390 844`, `$V open /settings`, `$V wait "Building the concept map"`, `$V proof models-narrow` and `$V eval '[...document.querySelectorAll("main, main *")].filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1 && !one.matches(".katex-mathml")).length'`. Prints `0`. The picture shows the tabs in two rows of two and all the boxes inside the window. Run `$V resize 1400 900` and `$V wait "New project"`. The left column is back.
- **One model for both.** Run `$V pick "Model for tutoring" "Haiku"`, `$V open /new`, `$V choose "$($V pdf Same formulas 2)"`, `$V wait "2 pages, 1 chapter"`, `$V click button "Read"`, `$V click button "Read it again"`, `$V wait "With Haiku 5.5"`, `$V proof models-one-reader` and `$V look`. Prints no `The model that is set for tutoring.`. The picture shows one model under the button.
- **Back to the start.** Run `$V open /settings`, `$V wait "Building the concept map"`, `$V pick "Model for tutoring" "Sonnet"`, `$V pick "Model for building the concept map" "Sonnet"`, `$V pick "Effort for reading pages" "High"`, `$V wait "Tutoring"`, `$V open /settings`, `$V wait "Building the concept map"` and `$V look`. Prints `value="Sonnet 5.6"`, `value="Low"`, `value="Sonnet 5.6"`, `value="Low"`, `value="Haiku 5.5"` and `value="High"`.

## Gotchas

- A Project can have its own. That is in [Project settings](project-settings.md).
- Choosing a model for tutoring also tries it with one answer. That is in [Test a model](test-a-model.md).
- The scripted model lists three made-up models beside Claude's: `only-medium`, `no-levels` and `text-only`. It answers in the same way for each, except that `text-only` takes every answer for right.
- `up --model claude` shows the list that Claude Code really gives, also while signed out.
