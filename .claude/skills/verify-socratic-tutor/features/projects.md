# Projects

A Project holds one learning endeavour. The Learner starts one by adding a PDF, and the app names it after the file. They see all of them newest first, and switch between them from the left column.

## Sub-features

- `project-create` makes a Project from a PDF and opens the Source's page.
- `project-list` shows every Project, newest first.
- `project-switch` opens another Project from the left column.
- `project-missing` explains an address with no Project.

## How to get to it (user POV)

- Open the app with no Projects yet: New Project is the first page.
- Choose `New Project` on the Projects page, `/`.
- Choose the Project's name at the top of the left column, then `New Project` or another Project.

## Driving it with verify.mjs

Preconditions:

- No Project is named `Abstract Algebra` or `Topology`.

- **Create.** Run `$V open /new`, `$V wait "What do you want to learn?"`, `$V choose "$($V pdf Abstract_Algebra)"`, `$V wait "The text has been read."` and `$V proof project-created`. The Project and its Source are both named `Abstract Algebra`.
- **Create from the left column.** Run `$V click button "Abstract Algebra"`, `$V click link "New Project"`, `$V choose "$($V pdf Topology)"` and `$V wait "The text has been read."`. The title is `Topology`.
- **Switch.** Run `$V click button "Topology"`, `$V click link "Abstract Algebra"`, `$V wait "Write a message to start a Thread."` and `$V eval 'document.querySelector("h1").innerText'`. Prints `"Abstract Algebra"`.
- **List.** Run `$V open /`, `$V wait "Topology"`, `$V proof project-list` and `$V eval '[...document.querySelectorAll("main li")].map((item) => item.innerText)'`. Prints `Topology` before `Abstract Algebra`.
- **New Project from the list.** Run `$V click link "New Project"` and `$V wait "What do you want to learn?"`. The page shows.
- **Missing Project.** Run `$V open /projects/nope`, `$V wait "There is no Project at this address."`, `$V click link "See your Projects"` and `$V wait "Topology"`. The list shows.
- **Proof of what is saved.** Run `$V rows projects`. Prints one row for each.

## Gotchas

- On the Projects page and on New Project, the left column's list is open already, so its button is named `Projects`. In a Project the button has the Project's name and the list starts closed.
- `click link "Topology"` on `/` finds two links with the same address, one in the left column and one in the list.
- The app can't rename or delete a Project yet.
- Files that are refused, and what the Source's page shows, are in [Sources](sources.md).
