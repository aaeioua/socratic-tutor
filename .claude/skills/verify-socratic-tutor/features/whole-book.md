# The whole book

Two buttons on a Source's page do a whole book at once. One has every page read closely that has maths, tables or figures, or is a scan. The other finds every Chapter's Concepts, one Chapter after the other. Each first says how much is left to do. While it is at work, its progress takes its place, with a button that stops it and keeps what is done. The Concepts are on the map, but no Thread is opened until the Learner starts a Chapter.

## Sub-features

- `whole-pages` counts the pages, then reads them.
- `whole-concepts` finds every Chapter's Concepts.
- `whole-stop` stops one of the two, and later does only what is left.
- `whole-start` starts a Chapter whose Concepts were found so.
- `whole-restart` carries on after the app is restarted.

## How to get to it (user POV)

- Choose a Source in the left column. The buttons are under "The whole book", below its Chapters.

## Driving it with verify.mjs

Preconditions:

- A book has two Chapters, neither started. Run `$V open /new`, `$V choose "$($V pdf Algebra book 10)"` and `$V wait "10 pages, 2 chapters"`.

- **Asks first.** Run `$V click button "Find every chapter's concepts…"`, `$V wait "2 chapters are still to do."`, `$V proof whole-concepts-ask` and `$V look`. Prints `uses your Claude allowance` and `button "Find them"`. The picture shows the question over the Source's page.
- **Stopped.** Run `$V click button "Find them"`, `$V wait "0 of 2 chapters"`, `$V proof whole-concepts-progress`, `$V click button "Stop, and keep what's done"`, `$V wait "Finishing what was begun…"` and `$V gone "Finishing what was begun…"`. The picture shows the progress where the button was, with the button that stops it. The Chapter that was begun is finished.
- **Only what is left.** Run `$V click button "Find every chapter's concepts…"`, `$V wait "1 chapter is still to do."`, `$V click button "Find them"`, `$V wait "0 of 1 chapter"` and `$V gone "Find every chapter's concepts"`. Nothing is left, so the button is gone.
- **On the map, without a Thread.** Run `$V click link "New thread"`, `$V click tab "Concepts"`, `$V wait "Idea on page 6"`, `$V proof whole-concepts-map` and `$V look`. Prints `button "Start Groups"` and `button "Start Rings"`. The picture shows Concepts under both Chapters, each with "Start".
- **Started.** Run `$V click button "Start Rings"`, `$V wait "You could begin with"`, `$V proof whole-start` and `$V look`. Prints `button "Begin Idea on page 3"`. The picture shows the Thread with that Concept offered.
- **Every page.** Run `$V open /new`, `$V choose "$($V pdf Formulas formulas 30)"`, `$V wait "30 pages, 1 chapter"`, `$V click button "Read every page closely…"`, `$V wait "30 pages are still to do"`, `$V proof whole-pages-ask`, `$V click button "Read them"`, `$V wait "of 30 pages"` and `$V proof whole-pages-progress`. The picture of the question has the number of pages, and the other shows how far it is.
- **The app restarted.** Run `$V compose restart app` and `$V wait "of 30 pages" 60`. It goes on by itself.
- **All read.** Run `$V gone "of 30 pages" 60`, `$V proof whole-pages-done` and `$V look`. Prints `Pages that may have errors` and `button "Find every chapter's concepts…"`. Prints no `button "Read every page closely…"`. The picture shows only the other button.
- **On a phone.** Run `$V resize 390 844`, `$V click button "Find every chapter's concepts…"`, `$V wait "1 chapter is still to do."`, `$V proof whole-phone`, `$V click button "Cancel"`, `$V gone "1 chapter is still to do."`, `$V proof whole-phone-page` and `$V resize 1400 900`. The picture shows the question at the bottom, and the other the page, with nothing wider than the screen.

## Gotchas

- The scripted model takes four seconds for a Chapter, so press "Stop" right after the progress shows. It takes two seconds for a page, and five are read at once.
- The first idea that the scripted model finds in Rings is one it shares with Groups, so the Thread on Rings begins with "Idea on page 3".
- "Read every page closely…" shows only once the app has counted the pages, and only if some are left.
- The scripted model never runs out of its allowance and never fails on a Chapter. Only the tests cover how a pause and a failure show.
