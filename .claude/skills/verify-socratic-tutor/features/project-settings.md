# Project settings

A page beside the left column where the Learner renames the Project, says what they want to learn, gives it models of its own, exports it as one zip, or deletes it with everything in it. A new name is saved as soon as they leave the box or press Enter, and can be undone. Before anything is deleted, a confirmation says how much goes.

## Sub-features

- `settings-rename` saves a new name, shows it everywhere, and takes it back with Undo.
- `settings-name-refused` keeps the old name if the box is left empty.
- `settings-models` gives a job a model and effort only for this Project, and has it follow every Project again.
- `settings-export` says what an Export has in it and that books are left out, with a link to each, and saves one.
- `settings-delete` says what goes, and deletes it if confirmed.
- `settings-last` opens New Project once no Project is left.

## How to get to it (user POV)

- Choose `Project settings` in the left column, under the Sources.

## Driving it with verify.mjs

Preconditions:

- The database is empty.
- Two Projects. Run `$V project Topology`, `$V project Algebra`, `$V send "Teach me about groups"` and `$V finished`.

- **Open.** Run `$V click link "Project settings"`, `$V wait "Delete this project"`, `$V proof settings-open` and `$V look`. Prints `link "Project settings"`. The picture shows the settings as a page beside the left column, without the right panel.
- **Rename.** Run `$V fill "Name" "Abstract Algebra"`, `$V press Enter`, `$V wait "Saved. It was “Algebra”."`, `$V proof settings-renamed` and `$V look`. Prints `button "Abstract Algebra"` and `button "Undo"`. The picture shows the new name at the top of the left column and in the box, with Undo under it.
- **Undo.** Run `$V click button "Undo"`, `$V gone "Saved. It was"` and `$V look`. Prints `button "Algebra"`. Prints no `Abstract Algebra`.
- **An empty name.** Run `$V fill "Name" " "`, `$V press Enter`, `$V wait "A project needs a name."`, `$V proof settings-name-refused` and `$V rows projects`. Prints `"name": "Algebra"`. The picture shows the reason under the box, and the old name at the top of the left column.
- **A model of its own.** Run `$V pick "Model for reading pages" "Opus"`, `$V wait "Only for this project."`, `$V pick "Effort for reading pages" "Max"`, `$V open /`, `$V click link "Algebra"`, `$V wait "Go on."`, `$V click link "Project settings"`, `$V wait "Only for this project."`, `$V resize 1400 1700`, `$V proof settings-models` and `$V look`. Prints `combobox "Model for tutoring" value="Same as every project: Sonnet 5.6"`, `combobox "Model for reading pages" value="Opus 5.6"` and `combobox "Effort for reading pages" value="Max"`. The picture shows the three jobs, and a button to go back under the last one alone.
- **The others don't have it.** Run `$V resize 1400 900`, `$V open /settings`, `$V wait "Building the concept map"` and `$V look`. Prints `combobox "Model for reading pages" value="Haiku 5.5"`.
- **At a phone's width.** Run `$V open /`, `$V click link "Algebra"`, `$V wait "Go on."`, `$V click link "Project settings"`, `$V wait "Only for this project."`, `$V resize 390 1700`, `$V proof settings-models-narrow` and `$V eval '[...document.querySelectorAll("main, main *")].filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1).length'`. Prints `0`. The picture shows the settings inside the window. Run `$V resize 1400 900` and `$V wait "New thread"`. The left column is back.
- **Follow every Project again.** Run `$V click button "Use the same as every project for reading pages"`, `$V gone "Only for this project."` and `$V look`. Prints `combobox "Model for reading pages" value="Same as every project: Haiku 5.5"` and `combobox "Effort for reading pages" value="High"`.
- **Before an Export.** Run `$V wait "It can't be loaded back in."`, `$V wait "Your books and other sources are left out."`, `$V resize 1400 1700`, `$V proof settings-export`, `$V resize 1400 900` and `$V look`. Prints `link "backups"`, `link "Algebra"` and `button "Export project"`. The picture shows what is in the zip, and the book that isn't as a link, above Delete This Project.
- **Cancel.** Run `$V open /`, `$V click link "Algebra"`, `$V wait "Go on."`, `$V click link "Project settings"`, `$V click button "Delete project…"`, `$V wait "This deletes 1 thread, 1 source, 0 concepts and 0 results"`, `$V wait "Copies stay in older backups for about a month."`, `$V proof settings-confirm`, `$V click button "Cancel"`, `$V gone "This deletes"` and `$V rows projects`. Prints `"name": "Algebra"`. The picture shows the confirmation over the page, with Cancel and a red Delete Project.
- **Delete while a reply is being written.** Run `$V click link "New thread"`, `$V send "And rings?" '["A ring ", 60000, "is more."]'`, `$V reply "A ring"`, `$V click link "Project settings"`, `$V click button "Delete project…"`, `$V wait "This deletes 2 threads, 1 source"`, `$V click button "Delete project"`, `$V wait "New project"`, `$V gone "Algebra"`, `$V proof settings-deleted` and `$V eval 'location.pathname + document.querySelector("h1").innerText'`. Prints `"/Projects"`. The picture shows the list of Projects with only Topology.
- **Nothing is left of it.** Run `for t in projects sources; do $V rows $t || exit 1; done`. Prints `"name": "Topology"`. Prints no `"name": "Algebra"`. Run `$V rows threads` and `$V rows messages`. Prints no `rings`.
- **The last one.** Run `$V open /`, `$V click link "Topology"`, `$V click link "Project settings"`, `$V click button "Delete project…"`, `$V wait "This deletes 0 threads, 1 source"`, `$V click button "Delete project"`, `$V wait "What do you want to learn?"` and `$V proof settings-last`. The picture shows New Project, with no Project in the left column.

## Gotchas

- Saving an Export and what is in it are tested by `npm run test:browser`, in `tests/browser/export.test.ts`. Pressing the button here puts the zip into the Downloads folder of this computer.
- What the Learner wants to learn is in [Start from a goal](goal.md).
- The rest of a Project is cleared in the background after it is gone from the page, so `rows` may still print some of a large one for a few seconds.
- Deleting while text keeps coming is tested by `npm run test:browser`. Here the reply pauses, so that its start can be seen first.
- With only an empty Thread page open, a Project has 0 Threads: one begins with its first message.
