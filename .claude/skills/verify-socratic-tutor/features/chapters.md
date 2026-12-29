# Chapters

Once a book's text is read, the app finds its Chapters with one request to the model. The Source's page shows both steps while they run, then the Chapters with their printed pages. The contents, answers, index and other pages are folded away.

## Sub-features

- `chapters-found` lists the Chapters, and the rest folded away.
- `chapters-single` makes a Source without a contents list one Chapter, or several if it is over 40 pages.
- `chapters-waiting` shows a first guess and the reason while no model can answer. See [Claude sign-in](claude-sign-in.md), which has the steps.
- `chapters-restart` carries on after Convex is stopped partway.

## How to get to it (user POV)

- Add a Source or start a Project from a PDF, and stay on the page that opens.
- Choose a Source in the left column.

## Driving it with verify.mjs

Preconditions:

- The page for a new Project is open. Run `$V open /new`.

- **Found.** Run `$V choose "$($V pdf Algebra book 10)"`, `$V wait "Finding the chapters…"`, `$V proof chapters-finding`, `$V wait "10 pages, 2 chapters"`, `$V proof chapters-found` and `$V look`. Prints `Groups`, `pp. 7–8`, `Rings` and `pp. 9–10`.
- **Folded away.** Run `$V gone "Preface"`. It is folded away. Run `$V eval 'document.querySelector("details").open = true'`, `$V proof chapters-unfolded` and `$V look`. Prints `Preface`, `Answers` and `Index`.
- **Saved.** Run `$V rows chapters`. Prints `"title": "Index"`, `"title": "Answers"`, `"title": "Rings"`, `"title": "Groups"` and `"title": "Preface"`. Run `$V rows passages`. Prints no `"page": 7`, `"page": 8`, `"page": 9` or `"page": 10`, because the answers and the index aren't taught from.
- **One Chapter, and many.** Run `$V click link "Add a source"`, `$V choose "$($V pdf Paper)"` and `$V wait "3 pages, 1 chapter"`. A short Source is one Chapter. Run `$V click link "Add a source"`, `$V choose "$($V pdf Long text 90)"` and `$V wait "90 pages, 3 chapters"`. A long one is split.
- **Stopped partway.** Run `$V click link "Add a source"`, `$V choose "$($V pdf Cut book 10)"`, `$V wait "Finding the chapters…"`, `$V compose kill convex`, `$V compose start convex` and `$V wait "10 pages, 2 chapters" 60`. It carries on by itself.

## Gotchas

- The scripted model takes a second, so look for `Finding the chapters…` straight after `choose`.
- After Convex is stopped, it can need half a minute to start.
- The waiting state ends by itself when the allowance returns or the Learner signs in. Only the tests cover that.
