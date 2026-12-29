# Projects

A Project holds one learning endeavour. The Learner starts one by adding a PDF, an EPUB, a text or a web page, or from a goal, and the app names it after that. They see all of them newest first, and switch between them from the left column.

## Sub-features

- `project-create` makes a Project from a file or a web page and opens the Source's page.
- `project-list` shows every Project, newest first.
- `project-switch` opens another Project from the left column.
- `project-missing` explains an address with no Project.

## How to get to it (user POV)

- Open the app with no Projects yet: New Project is the first page.
- Choose `New project` on the Projects page, `/`.
- Choose the Project's name at the top of the left column, then `New project` or another Project.

## Driving it with verify.mjs

Preconditions:

- No Project is named `Abstract Algebra` or `Topology`.

- **Create.** Run `$V open /new`, `$V wait "What do you want to learn?"`, `$V choose "$($V pdf Abstract_Algebra)"`, `$V wait "3 pages, 1 chapter"`, `$V proof project-created` and `$V look`. Prints `Abstract Algebra`, the Source, and `button "Abstract Algebra"`, the Project.
- **Create from the left column.** Run `$V click button "Abstract Algebra"`, `$V click link "New project"`, `$V choose "$($V pdf Topology)"`, `$V wait "3 pages, 1 chapter"` and `$V eval 'document.querySelector("h1").innerText'`. Prints `"Topology"`.
- **Switch.** Run `$V click button "Topology"`, `$V click link "Abstract Algebra"`, `$V wait "Write a message to start a thread."` and `$V eval 'document.querySelector("h1").innerText'`. Prints `"Abstract Algebra"`.
- **List.** Run `$V open /`, `$V wait "Topology"`, `$V proof project-list` and `$V eval '[...document.querySelectorAll("main li")].map((item) => item.innerText)'`. Prints `Topology` before `Abstract Algebra`.
- **New Project from the list.** Run `$V click link "New project"` and `$V wait "What do you want to learn?"`. The page shows.
- **Missing Project.** Run `$V open /projects/nope`, `$V wait "There is no project at this address."`, `$V click link "See your projects"` and `$V wait "Topology"`. The list shows.
- **Proof of what is saved.** Run `$V rows projects`. Prints `"name": "Topology"` and `"name": "Abstract Algebra"`.

## Gotchas

- On the Projects page and on New Project, the left column's list is open already, so its button is named `Projects`. In a Project the button has the Project's name and the list starts closed.
- `click link "Topology"` on `/` finds two links with the same address, one in the left column and one in the list.
- Renaming and deleting are in [Project settings](project-settings.md).
- Starting from a goal is in [Start from a goal](goal.md).
- Files that are refused, and what the Source's page shows, are in [Sources](sources.md).
