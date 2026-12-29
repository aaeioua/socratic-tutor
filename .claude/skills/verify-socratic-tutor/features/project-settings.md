# Project settings

A page beside the left column where the Learner renames the Project, says what they want to learn, or deletes it with everything in it. A new name is saved as soon as they leave the box or press Enter, and can be undone. Before anything is deleted, a confirmation says how much goes.

## Sub-features

- `settings-rename` saves a new name, shows it everywhere, and takes it back with Undo.
- `settings-name-refused` keeps the old name if the box is left empty.
- `settings-delete` says what goes, and deletes it if confirmed.
- `settings-last` opens New Project once no Project is left.

## How to get to it (user POV)

- Choose `Project settings` in the left column, under the Sources.

## Driving it with verify.mjs

Preconditions:

- The database is empty.
- Two Projects. Run `$V project Topology`, `$V project Algebra`, `$V send "Teach me about groups"` and `$V finished`.

- **Open.** Run `$V click link "Project settings"`, `$V wait "Delete this Project"`, `$V proof settings-open` and `$V look`. Prints `link "Project settings"`. The picture shows the settings as a page beside the left column, without the right panel.
- **Rename.** Run `$V fill "Name" "Abstract Algebra"`, `$V press Enter`, `$V wait "Saved. It was “Algebra”."`, `$V proof settings-renamed` and `$V look`. Prints `button "Abstract Algebra"` and `button "Undo"`. The picture shows the new name at the top of the left column and in the box, with Undo under it.
- **Undo.** Run `$V click button "Undo"`, `$V gone "Saved. It was"` and `$V look`. Prints `button "Algebra"`. Prints no `Abstract Algebra`.
- **An empty name.** Run `$V fill "Name" " "`, `$V press Enter`, `$V wait "A Project needs a name."`, `$V proof settings-name-refused` and `$V rows projects`. Prints `"name": "Algebra"`. The picture shows the reason under the box, and the old name at the top of the left column.
- **Cancel.** Run `$V open /`, `$V click link "Algebra"`, `$V wait "Go on."`, `$V click link "Project settings"`, `$V click button "Delete Project…"`, `$V wait "This deletes 1 Thread, 1 Source, 0 Concepts and 0 results"`, `$V wait "Copies stay in older Backups for about a month."`, `$V proof settings-confirm`, `$V click button "Cancel"`, `$V gone "This deletes"` and `$V rows projects`. Prints `"name": "Algebra"`. The picture shows the confirmation over the page, with Cancel and a red Delete Project.
- **Delete while a reply is being written.** Run `$V click link "New Thread"`, `$V send "And rings?" '["A ring ", 60000, "is more."]'`, `$V reply "A ring"`, `$V click link "Project settings"`, `$V click button "Delete Project…"`, `$V wait "This deletes 2 Threads, 1 Source"`, `$V click button "Delete Project"`, `$V wait "New Project"`, `$V gone "Algebra"`, `$V proof settings-deleted` and `$V eval 'location.pathname + document.querySelector("h1").innerText'`. Prints `"/Projects"`. The picture shows the list of Projects with only Topology.
- **Nothing is left of it.** Run `for t in projects sources; do $V rows $t || exit 1; done`. Prints `"name": "Topology"`. Prints no `"name": "Algebra"`. Run `$V rows threads` and `$V rows messages`. Prints no `rings`.
- **The last one.** Run `$V open /`, `$V click link "Topology"`, `$V click link "Project settings"`, `$V click button "Delete Project…"`, `$V wait "This deletes 0 Threads, 1 Source"`, `$V click button "Delete Project"`, `$V wait "What do you want to learn?"` and `$V proof settings-last`. The picture shows New Project, with no Project in the left column.

## Gotchas

- What the Learner wants to learn is in [Start from a goal](goal.md).
- The rest of a Project is cleared in the background after it is gone from the page, so `rows` may still print some of a large one for a few seconds.
- Deleting while text keeps coming is tested by `npm run test:browser`. Here the reply pauses, so that its start can be seen first.
- With only an empty Thread page open, a Project has 0 Threads: one begins with its first message.
