# Socratic Tutor verification map

The maintained source for verifying what the Learner sees and does. Read this, then follow the file of the feature you are verifying.

## Baseline preconditions

- `$V up` has printed `ready:` and `$V doctor` passes. `V` and the commands are explained in [SKILL.md](../SKILL.md).
- The window is 1400 by 900.
- A file that needs a Project makes its own, so the files can be followed in any order. The exception is a precondition that says the database is empty.

## Driving conventions

- Commands are literal. Run them in order: each starts from the page the last one left.
- A bullet's last sentence is what must be true afterwards. The command checks it unless the sentence starts with "Prints".
- Put the window back to 1400 by 900 after changing it.

## Proof and skip reporting

SKILL.md, under Evidence, says what a proof must show and how to report a way in that you couldn't drive.

## Feature entry contract

Each file has a title, one paragraph on what the Learner sees, and these H2 sections in this order: `Sub-features`, `How to get to it (user POV)`, `Driving it with verify.mjs`, `Gotchas`. Name only what the Learner can see or do, commands, and proof. Use the words in `GLOSSARY.md`.

## Features

- [Open the app](open-the-app.md): the first page, the page shown while it starts, restarts, and refused addresses.
- [Projects](projects.md): start one from a PDF, list and switch.
- [Sources](sources.md): add a PDF, follow its reading, files that are refused, and a restart partway.
- [Chapters](chapters.md): see a book's Chapters, with the rest folded away, and what shows while no model can answer.
- [Concepts](concepts.md): start a Chapter, follow the wait in its Thread, and see its Concepts, those it shares with the map, and their details.
- [Page reading](page-reading.md): follow the closer reading of a started Chapter's pages, a pause, and the pages that may have errors.
- [Book](book.md): read a Source's original pages, turn them, go to a printed number, and come back to the same page.
- [Threads](threads.md): start, list, reopen, and read back a long one.
- [Replies](replies.md): text that appears as it is written, a closed page, stopping, crashes, failures, maths, code and links.
- [Tutoring](tutoring.md): the sample Project, a question and its answers, "Just tell me", and who leads.
- [Page layout](page-layout.md): the right panel, and the menu in a narrow window.
- [Theme](theme.md): light, dark, or as the system is set.
- [Claude sign-in](claude-sign-in.md): what the Learner sees before signing in. Needs `up --model claude`.
