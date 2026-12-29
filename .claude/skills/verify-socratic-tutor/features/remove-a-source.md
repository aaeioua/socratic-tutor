# Remove a Source, or download it

At the bottom of a Source's page, the Learner can save the original file, or the saved copy of a web page, and remove the Source. Before it is removed, a window says how many of its Concepts go and how many stay. What they have shown they know stays, and so does every Thread. A Citation to the removed Source shows its sentence and says that its place is gone.

## Sub-features

- `remove-source-offered` is the bottom of a Source's page, with "Download" and "Remove source…".
- `remove-source-asked` says what goes and what stays before anything is removed.
- `remove-source-concepts` lists the Concepts that no Source teaches any more.
- `remove-source-citation` says in the right panel that the cited Source is gone.
- `remove-source-citation-phone` says it inside the Thread, at phone width.

## How to get to it (user POV)

- Choose a Source in the left column, and go down to "This source".

## Driving it with verify.mjs

Preconditions:

- A book is there, with a Chapter started, one Concept known and a Citation in its Thread. Run `$V open /new`, `$V choose "$($V pdf Only book 10)"`, `$V wait "10 pages, 2 chapters"`, `$V click button "Start Rings"`, `$V wait "2 new concepts are on your map."`, `$V send "Hi" "$($V find '{"pages": ["p. 9"]}')" "$($V turn other 'Two operations make a ring [p. 9 "p5w11 p5w12 p5w13 p5w14"].')"`, `$V finished`, `$V click tab "Concepts"`, `$V click button "Idea on page 5"`, `$V click button "I know this"` and `$V wait "Mastered"`.

- **Offered.** Run `$V click link "Only 10 pp."`, `$V wait "This source"`, `$V eval "document.querySelector('a[href*=\"?save=\"]').scrollIntoView({ block: 'center' })"`, `$V proof remove-source-offered` and `$V look`. Prints `link "Download"` and `button "Remove source…"`. The picture shows both buttons under "This source".
- **The file.** Run `$V eval "fetch(document.querySelector('a[href*=\"?save=\"]').href).then((answer) => answer.headers.get('content-disposition'))"`. Prints `attachment` and `Only.pdf`.
- **Asked.** Run `$V click button "Remove source…"`, `$V wait "Of its concepts, 1 goes and 1 stays."`, `$V wait "Copies stay in older backups for about a month."` and `$V proof remove-source-asked`. The picture shows what goes and what stays, over the page.
- **Cancelled.** Run `$V click button "Cancel"`, `$V gone "Of its concepts"` and `$V look`. Prints `link "Download"`.
- **Removed.** Run `$V click button "Remove source…"`, `$V wait "Of its concepts, 1 goes and 1 stays."`, `$V click button "Remove source"`, `$V wait "Two operations make a ring"`, `$V click tab "Concepts"`, `$V wait "No source teaches this any more."`, `$V click button "All concepts"`, `$V proof remove-source-concepts` and `$V look`. Prints `No source` and `Idea on page 5`. Prints no `Idea on page 6`. The picture shows the Concept under "No source", beside the Thread.
- **The Citation.** Run `$V click button "(p. 9)"`, `$V wait "has been removed, so the place it points to is gone."` and `$V proof remove-source-citation`. The picture shows the cited sentence in the right panel, and that its Source is gone.
- **On a phone.** Run `$V resize 390 844`, `$V open /`, `$V click link "Only"`, `$V wait "Two operations make a ring"`, `$V click button "(p. 9)"`, `$V wait "has been removed, so the place it points to is gone."` and `$V proof remove-source-citation-phone`. The picture shows the same inside the Thread, and nothing wider than the screen. Run `$V resize 1400 900`, `$V send "And now?" "$($V turn other 'Now we go on.')"`, `$V reply "Now we go on."` and `$V finished`. The Thread goes on.
- **Another book.** Run `$V click link "Add a source"`, `$V choose "$($V pdf Next book 10)"` and `$V wait "10 pages, 2 chapters"`. The Project takes a new Source.
- **What is saved.** Run `$V rows sources`. Prints `"Next"`. Prints no `"Only"`. Run `$V rows projects`. Prints `"removedSourceNumbers"`.

## Gotchas

- The made-up book prints 5 on its first page, so "Idea on page 5" is on the page that prints 9.
- The browser that `verify.mjs` drives saves no files. `npm run test:browser` downloads one of 67 MB, on a computer and on a phone.
- A Concept stays if it has anything in the log, or if another Source teaches it.
- The pages and passages go in steps after the Source has gone from the page, so `rows pages` can still show some for a moment.
