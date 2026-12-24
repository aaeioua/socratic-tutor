# Projects

A Project holds one learning endeavour. The Learner names it to create it, sees all of them newest first, and switches between them from the left column.

## Sub-features

- `project-create` makes a Project and opens it.
- `project-refuse` explains a name that is missing or too long, and keeps what was typed.
- `project-list` shows every Project, newest first.
- `project-switch` opens another Project from the left column.
- `project-missing` explains an address with no Project.

## How to get to it (user POV)

- Open the app with no Projects yet: the form is the first page.
- Choose `New Project` on the Projects page, `/`.
- Choose the Project's name at the top of the left column, then `New Project` or another Project.
- Press Enter in the name's box, or choose `Create Project`.

## Driving it with verify.mjs

Preconditions:

- No Project is named `Algebra` or `Topology`.

- **Missing name.** Run `$V open /new`, `$V click button "Create Project"` and `$V wait "Give the Project a name."`. The message is under the box.
- **Long name.** Run `$V fill "What do you want to learn?" "$(printf 'n%.0s' {1..201})"`, `$V click button "Create Project"` and `$V wait "Use a name of 200 characters or fewer."`. The box keeps the name.
- **Create with the button.** Run `$V fill "What do you want to learn?" "  Algebra  "`, `$V click button "Create Project"`, `$V wait "Write a message to start a Thread."` and `$V proof project-created`. The title is `Algebra`.
- **Create from the left column, with Enter.** Run `$V click button "Algebra"`, `$V click link "New Project"`, `$V fill "What do you want to learn?" "Topology"`, `$V press Enter` and `$V wait "Write a message to start a Thread."`. The title is `Topology`.
- **Switch.** Run `$V click button "Topology"`, `$V click link "Algebra"` and `$V eval 'document.querySelector("h1").innerText'`. Prints `"Algebra"`.
- **List.** Run `$V open /`, `$V wait "Topology"`, `$V proof project-list` and `$V eval '[...document.querySelectorAll("main li")].map((item) => item.innerText)'`. Prints `Topology` before `Algebra`.
- **New Project from the list.** Run `$V click link "New Project"` and `$V wait "This becomes the Project's name."`. The form shows.
- **Missing Project.** Run `$V open /projects/nope`, `$V wait "There is no Project at this address."`, `$V click link "See your Projects"` and `$V wait "Topology"`. The list shows.
- **Proof of what is saved.** Run `$V rows projects`. Prints one row for each, with the name `Algebra` without the spaces around it, and none for the refused names.

## Gotchas

- On the Projects page and on the form, the left column's list is open already, so its button is named `Projects`. In a Project the button has the Project's name and the list starts closed.
- `click link "Algebra"` on `/` finds two links with the same address, one in the left column and one in the list.
- The app can't rename or delete a Project yet.
