# The cost before starting

Before a Chapter or a job for a whole book starts, the Learner sees roughly what that takes. For a paid model on OpenRouter it is an amount in dollars, on the button that starts a Chapter and in the questions before the other jobs. For free models and Ollama it is the number of requests. For Claude Pro there is no number, only that it uses the allowance. Nothing waits for an estimate, and adding a Source shows none.

## Sub-features

- `cost-claude` names the Claude allowance, and has no amount on a button.
- `cost-start` has the amount on the button that starts a Chapter.
- `cost-whole-book` has the amount in both questions, with what is left of the key's limit.
- `cost-again` has it in the questions before a Chapter's Concepts are found again or its pages read again.
- `cost-real` goes by what was charged once a Chapter was done.
- `cost-free` and `cost-mixed` count requests, and name Claude only for its own job.

## How to get to it (user POV)

- Choose a Source in the left column. Its Chapters each have "Start", and the two buttons under "The whole book" ask first.
- "More for (a chapter)" in the same list leads to the questions for finding its Concepts again and reading its pages again.
- "Start" is also above each Chapter's Concepts in the right panel, as a list and as a map, and under a reply that offers a Chapter which wasn't started.

## Driving it with verify.mjs

Preconditions:

- No OpenRouter key is entered, and Claude does all jobs.

- **Claude Pro.** Run `$V open /new`, `$V choose "$($V pdf Priced formulas 30)"`, `$V wait "Read every page closely…"`, `$V proof cost-claude` and `$V look`. Prints `Starting a chapter uses your Claude allowance, and may pause until that returns.` and `button "Start Priced"`. Prints no `$`. The picture shows that line above the Chapter, and only "Start" on its button.
- **Its questions.** Run `$V click button "Read every page closely…"`, `$V wait "This uses your Claude allowance, and may pause until that returns."`, `$V click button "Cancel"` and `$V gone "This uses your Claude allowance"`. The question is closed.
- **A key.** Run `$V open /settings`, `$V wait "Make a key on OpenRouter"`, `$V fill "OpenRouter key" sk-or-v1-planted-key-with-a-cap-7f3a`, `$V click button "Save key"`, `$V wait "used this month."`, `$V click button "Use OpenRouter for all three jobs"` and `$V wait "judged one wrong answer rightly"`. OpenRouter does all three.
- **On the button.** Run `$V open /`, `$V click link "Priced"`, `$V click text "30 pp."`, `$V wait 'Start, about $0.30'`, `$V proof cost-start` and `$V look`. Prints `button "Start Priced, about $0.30"`. Prints no `Claude allowance`. The picture shows the amount on the button, in one line with the title.
- **The whole book.** Run `$V click button "Find every chapter's concepts…"`, `$V wait 'This costs about $0.24 on OpenRouter.'`, `$V proof cost-whole-book` and `$V look`. Prints `$6.60 of your key's $10 limit is left this month.`. Prints no `Claude`. The picture shows both in the question.
- **From real costs.** Run `$V click button "Cancel"`, `$V click button 'Start Priced, about $0.30'`, `$V wait "on your map." 60`, `$V click link "Priced 30 pp."`, `$V click button "More for Priced"`, `$V click menuitem "Find its concepts again…"`, `$V wait 'This costs about $0.02 on OpenRouter.' 20`, `$V proof cost-real` and `$V click button "Cancel"`. The picture shows the amount of the two requests that it took.
- **Free models and Claude.** Run `$V open /settings`, `$V pick "Model for building the concept map" "Free models"`, `$V pick "Model for reading pages" "Opus 5.6"`, `sleep 2`, `$V open /new`, `$V choose "$($V pdf Mixed formulas 30)"`, `$V wait "Start, about 2 free requests"`, `$V proof cost-mixed` and `$V look`. Prints `Reading a chapter's pages uses your Claude allowance, and may pause until that returns.` and `button "Start Mixed, about 2 free requests"`. The picture shows the number on the button, and the line that names Claude for the pages alone.
- **In the right panel.** Run `$V click link "New thread"`, `$V click tab "Concepts"`, `$V wait "Reading a chapter's pages uses your Claude allowance"`, and `$V proof cost-list`. The picture shows the line that names Claude, and the title beside the button with the number. Run `$V click radio "Map"`, `$V proof cost-map` and `$V click radio "List"`. The picture shows the same above the map.
- **On a phone.** Run `$V resize 390 844`, `$V proof cost-phone` and `$V eval '[...document.querySelectorAll("main, main *")].filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1).length'`. Prints `0`. The picture shows the title, the pages and the button inside the window.
- **Back to the start.** Run `$V resize 1400 900`, `$V open /settings`, `$V click button "Use Claude Pro for all three jobs"`, `$V gone "Use Claude Pro for all three jobs"`, `$V click button "Remove key…"`, `$V click button "Remove key"` and `$V wait "Make a key on OpenRouter"`. The models are as in a new install.

## Gotchas

- `pick` takes the first option that starts with the text, and the model in use comes first. For Claude's own, pick one that the key isn't used for.
- The stand-in for OpenRouter charges $0.01 for each answer, whatever its length, so the amounts fall once a Chapter was done.
- Until the book's pages are counted, which takes a second or two, the button counts all of a Chapter's pages.
- The question for reading pages again and the offer under a reply aren't driven here: `convex/estimates.test.ts` has their amounts.
- That a job will pause before it finishes, several days of free requests and an unknown price are only in `convex/estimates.test.ts` and `src/lib/estimate-words.test.ts`.
