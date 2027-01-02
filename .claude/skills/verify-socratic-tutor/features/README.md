# Socratic Tutor verification map

The maintained source for verifying what the Learner sees and does. Read this, then follow the file of the feature you are verifying.

## Baseline preconditions

- `$V up` has printed `ready:` and `$V doctor` passes. `V` and the commands are explained in [SKILL.md](../SKILL.md).
- The window is 1400 by 900.
- A file that needs a Project makes its own, so the files can be followed in any order. The exception is a precondition that says the database is empty.

## Driving conventions

`$V run <feature>` takes the bullets under `Driving it with verify.mjs` in order, each from the page the last one left. It refuses a file that breaks one of these rules, and `npm run check` does too.

- **Commands** are in a sentence that starts with "Run", in backticks, joined by commas and "and" alone. Each is literal Bash, as it would be typed. For one that must fail, put `! ` before it. In a loop, use `|| exit 1`, because `break` hides a failure.
- **Results** are all the sentences after the commands, up to the next "Run". A bullet with a title ends with one. Each is one of these:
  - "Prints" and values in backticks: the last command's output has them, as whole words and in this order. "Prints no" and values: it has none of them.
  - "The picture": what to see in the picture that a `proof` among the commands took. Nothing checks it, so `run` lists it for you to look at.
  - Anything else is what the last command checks by failing: `wait`, `gone`, `reply`, `finished`, `npm run` or a command after `! `. A `proof` may follow it. A name in backticks is one that these commands wait for.
- **Explanations** go before the first "Run", or in `Gotchas`. So does what only the developer can do.
- **Another model**: a precondition with `$V up --model claude` in it makes the file need that instance.
- Put the window back to 1400 by 900 after changing it.

## Proof and skip reporting

SKILL.md, under Evidence, says what a proof must show and how to report a way in that you couldn't drive.

## Feature entry contract

Each file has a title, one paragraph on what the Learner sees, and these H2 sections in this order: `Sub-features`, `How to get to it (user POV)`, `Driving it with verify.mjs`, `Gotchas`. Name only what the Learner can see or do, commands, and proof. Use the words in `GLOSSARY.md`.

## Features

- [First run](first-run.md): the page of a new install, on which the Learner connects a provider or restores a Backup. Needs `up --model claude`.
- [Open the app](open-the-app.md): the first page, the page shown while it starts, restarts, and refused addresses.
- [Password](password.md): the page that asks for it, wrong tries and the wait, and what changing it does.
- [Projects](projects.md): start one from a file or a web page, list and switch.
- [Start from a goal](goal.md): write what to learn, have its Concept Map drafted, add a Source later, and change the goal.
- [Project settings](project-settings.md): rename a Project, give it its own models, export it, and delete it with everything in it.
- [Instructions](instructions.md): say how the tutor should write, and set what it does, for one Project or for every one.
- [Sources](sources.md): add a PDF, an EPUB, a text or a web page, follow its reading, what is refused, and a restart partway.
- [Remove a Source](remove-a-source.md): download the original file, see what goes and what stays, and remove it.
- [Chapters](chapters.md): see a book's Chapters, with the rest folded away, and what shows while no model can answer.
- [Concepts](concepts.md): start a Chapter, follow the wait in its Thread, and see its Concepts, those it shares with the map, and their details.
- [The Concept Map, drawn](concept-map.md): the map in place of the list, selecting a Concept, its details and back.
- [Page reading](page-reading.md): follow the closer reading of a started Chapter's pages, a pause, the pages that may have errors, and having a page or a Chapter read again.
- [Find Concepts again](find-again.md): have a Chapter's Concepts looked for again, what stays and what goes, and what it says afterwards.
- [The whole book](whole-book.md): read every page closely and find every Chapter's Concepts, how far that is, and stopping it.
- [Book](book.md): read a Source's original pages, turn them, go to a printed number, and come back to the same page. Read a text by its headings, an EPUB by its own pages, and the saved copy of a web page. Press the mark of a Concept beside any of them.
- [Threads](threads.md): start, list, reopen, read back a long one, rename, and delete.
- [Replies](replies.md): text that appears as it is written, a closed page, stopping, crashes, failures, maths, code and links.
- [Edit the last message](edit-last-message.md): change it, and have the tutor reply again in place of the old reply.
- [Photos](photos.md): add photos of handwritten work, have them read, correct the text and send it, and say later that one was misread.
- [Tutoring](tutoring.md): the sample Project, a question and its answers, "Just tell me", and who leads.
- [Mastery](mastery.md): the line under each judged answer, the bars above the Thread, each Concept's status, and the answers behind it.
- [Corrections](corrections.md): "I know this" and "I don't know this", and what a later miss does.
- [Edit a Concept](edit-a-concept.md): rename a Concept, add, reword and remove its Parts, and undo that.
- [Change what a Concept needs](change-what-a-concept-needs.md): add and remove Prerequisites, and what happens when a link closes a loop.
- [Delete a Concept](delete-a-concept.md): delete one with a confirmation, go on in its Thread, and bring it back.
- [Merge two Concepts](merge-two-concepts.md): choose one to merge into another, change which Parts are the same, see the result first, and undo it.
- [Split a Concept](split-a-concept.md): move some Parts to a new one, see both first, and undo it.
- [Not the same](not-the-same.md): have a Chapter's version of a matched Concept be one of its own, and undo it.
- [Taught from](taught-from.md): choose which of several books a Concept is taught from.
- [Due](due.md): when a mastered Concept is next to be reviewed, and the mark on one that is Due.
- [Review](review.md): the line that offers a Review, its questions one Concept at a time, leaving it and going on.
- [Report a reply](report-a-reply.md): say what is wrong with a reply, have the tutor check a judgement again, and export the reply.
- [Through a Chapter](through-a-chapter.md): the Concept a Chapter's Thread offers first, going on to the next, and "Work on this".
- [Add from a Thread](add-from-a-thread.md): the offer to add what the Learner asked about to the map, or to start its Chapter, and Undo.
- [Lookups](lookups.md): the tutor looks in the book, cites its pages, and moves on to another Concept.
- [Citations](citations.md): press a page number in a reply, and see the cited lines highlighted, or the words in a text, or on a phone the lines, the page's text and the original.
- [Backups](backups.md): the daily copy in the backups folder, the line that says one failed, and the tab in Settings that lists them, downloads one and restores one, also from a file.
- [When the app can't open](cannot-open.md): the pages for missing data and for a version older than the data, and restoring a Backup.
- [Page layout](page-layout.md): the right panel, and the menu in a narrow window.
- [Models](models.md): Settings, with the model and the effort of each of the three jobs.
- [Test a model](test-a-model.md): Settings, where the model for tutoring judges answers whose right judgement is known.
- [Continue on another model](continue-on-another-model.md): when a model can't answer, go on with one of another provider, change back, and say if paid extra usage may be used.
- [OpenRouter](openrouter.md): enter a key, have OpenRouter do the three jobs, find another of its models, and remove the key.
- [Ollama](ollama.md): see how to run it beside the app and use that one, enter the address of another, choose a model in it for a job, have none read pages, change the context, and remove the address.
- [Spending](spending.md): Settings, with what this month cost by Project and by job, the Claude allowance used, and the number of other requests.
- [The cost before starting](cost-before-starting.md): what a Chapter or a whole book will roughly take, on the button and in the questions.
- [How it's going](how-its-going.md): Settings, with the measures of the tutoring, and the switch and values for the estimate.
- [On your phone](on-your-phone.md): the page that explains how to reach the app from a phone, and opening it to the network.
- [Version](version.md): Settings, with the version of the app that runs and how to update it.
- [Theme](theme.md): light, dark, or as the system is set.
- [The sign-in ends](sign-in-ends.md): the line in the last three days of a Claude sign-in. Needs `up --model claude`.
- [Claude sign-in](claude-sign-in.md): what the Learner sees before signing in. Needs `up --model claude`.
