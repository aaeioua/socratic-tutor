# Spending

Settings has a tab "Spending". For paid models on OpenRouter it shows what this month cost, by Project and by job, and apart from that what the key was used for outside the app. For Claude Pro it shows how much of the five-hour and the weekly allowance is used and when each returns, and never dollars. For Ollama and free models it shows the number of requests. Earlier months follow. What was never used isn't there, and a deleted Project stays under its last name.

## Sub-features

- `spending-empty` says that nothing has been used yet.
- `spending-claude` shows both allowances.
- `spending-openrouter` shows the month's total, its two splits, and the use outside the app.
- `spending-deleted` lists a deleted Project.
- `spending-free` shows the number of requests to free models.
- `spending-narrow` fits a phone's width.

## How to get to it (user POV)

- Choose `Settings` at the bottom of the left column, on any page, then the tab `Spending`.

## Driving it with verify.mjs

Preconditions:

- The database is empty.

- **Nothing yet.** Run `$V open /settings`, `$V click tab "Spending"`, `$V wait "Nothing has been used yet."` and `$V proof spending-empty`. The picture shows four tabs and that line alone.
- **Claude Pro.** Run `$V project "On Claude"`, `$V send "Hi" '["Hello."]'`, `$V reply "Hello."`, `$V finished`, `$V open /settings`, `$V click tab "Spending"`, `$V wait "76% used"`, `$V proof spending-claude` and `$V look`. Prints `Claude Pro`, `Five-hour allowance`, `11% used`, `It returns on`, `Weekly allowance`, `76% used` and `As of`. Prints no `OpenRouter`, `Ollama` and `charged in`. The picture shows a bar for each allowance.
- **OpenRouter.** Run `$V open /settings`, `$V wait "Make a key on OpenRouter"`, `$V fill "OpenRouter key" sk-or-v1-planted-key-with-a-cap-7f3a`, `$V click button "Save key"`, `$V wait "used this month."`, `$V click button "Use OpenRouter for all three jobs"`, `$V wait "judged one wrong answer rightly"`, `$V project "On OpenRouter"`, `$V send "Hi" '["Hello."]'`, `$V reply "Hello."`, `$V finished`, `$V open /settings`, `$V click tab "Spending"`, `$V wait "Other use of your key this month"`, `$V proof spending-openrouter` and `$V look`. Prints `charged in`, `By project`, `On OpenRouter`, `Tests of models`, `By job`, `Tutoring`, `Building the concept map`, `Reading pages`, `Outside the app` and `Claude Pro`. The picture shows the total, the two splits that each come to it, and the other use of the key.
- **A reply that is stopped.** Run `$V project "Stopped"`, `$V send "Hi" '["Hello",20000,"."]'`, `$V reply "Hello"`, `$V click button "Stop"`, `$V finished`, `$V open /settings`, `$V click tab "Spending"`, `$V wait $'Tutoring\n$0.03' 30`. Its charge is in that amount.
- **A deleted Project.** Run `$V open /`, `$V click link "Stopped"`, `$V click link "Project settings"`, `$V click button "Delete project…"`, `$V click button "Delete project"`, `$V wait "New project"`, `$V open /settings`, `$V click tab "Spending"`, `$V wait "Stopped (deleted)"` and `$V proof spending-deleted`. The picture shows that Project with its charge.
- **Free models.** Run `$V open /settings`, `$V pick "Model for tutoring" "Free models"`, `$V wait "judged one wrong answer rightly"`, `$V open /settings`, `$V click tab "Spending"`, `$V wait "Free models on OpenRouter"` and `$V proof spending-free`. The picture shows a number of requests for them, and no dollars.
- **At a phone's width.** Run `$V resize 390 844`, `$V open /settings`, `$V click tab "Spending"`, `$V wait "Stopped (deleted)"`, `$V proof spending-narrow` and `$V eval '[...document.querySelectorAll("main, main *")].filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1).length'`. Prints `0`. The picture shows the tabs in two rows of two, and the amounts inside the window.
- **Back to the start.** Run `$V resize 1400 900`, `$V open /settings`, `$V click button "Use Claude Pro for all three jobs"`, `$V gone "Use Claude Pro for all three jobs"`, `$V click button "Remove key…"`, `$V click button "Remove key"` and `$V wait "Make a key on OpenRouter"`. The models are as in a new install.

## Gotchas

- What a stopped reply was charged comes some seconds after it. Then tutoring has come to $0.03: a test and two replies.
- The stand-in for OpenRouter charges $0.01 for each answer of a paid model, and says that the key was used for $3.40 this month.
- Choosing a model for tutoring tests it with one answer, which is a request like any other. It is listed under "Tests of models".
- No step here shows an earlier month, because the app's own clock can't be moved. `convex/spending.test.ts` does.
- `$V rows costs` has one row a request, with the Chapter or the number of pages it was for. `$V rows spending` has what they come to.
