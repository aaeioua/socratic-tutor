# Page reading

When the Learner starts a Chapter, a second model reads its scanned pages and its pages with maths, tables or figures, while the Concepts are found. The Source's page shows how far it has got. A page that can't be read well twice is listed there, and marked in the book, so that the Learner checks the original.

## Sub-features

- `reading-progress` counts the pages that have been read.
- `reading-errors` lists the pages that may have errors, each opening the book.
- `reading-mark` says so above such a page in the book.
- `reading-paused` says why reading waits, and goes on by itself.
- `reading-restart` carries on after Convex is stopped partway.

## How to get to it (user POV)

- Start a Chapter, then choose its Source in the left column.
- Open a page in the book.

## Driving it with verify.mjs

Preconditions:

- A book with formulas on every page has one Chapter, not started. Run `$V open /new`, `$V choose "$($V pdf Algebra formulas 30)"` and `$V wait "30 pages, 1 Chapter"`.

- **Progress.** Run `$V click button "Start Algebra"`, `$V click text "30 pp."`, `$V wait "Reading the pages with maths"`, `$V proof reading-progress` and `$V wait "of 30 pages"`. The count is out of 30 pages.
- **Paused.** Run `$V compose restart app`, `$V wait "haven't been read closely"` and `$V proof reading-paused`. The picture shows that the app goes on by itself. Run `$V wait "Reading the pages with maths" 60`. It did.
- **Pages with errors.** Run `$V wait "Pages that may have errors"`, `$V gone "Reading the pages with maths" 60`, `$V proof reading-errors` and `$V look`. Prints `button "p. 6"`, the second page of the file. Prints no `button "p. 5"` or `button "p. 7"`.
- **Mark in the book.** Run `$V click button "p. 6"`, `$V wait "couldn't read this page well"` and `$V proof reading-mark`. Run `$V click button "Next page"` and `$V gone "couldn't read this page well"`. The mark is gone.
- **Saved.** The rows are the newest first. Run `$V rows pages`. Prints `"n": 30`, `"status": "read"`, `"vision":`, `"n": 2` and `"status": "may_have_errors"`.
- **Stopped partway.** Run `$V open /new`, `$V choose "$($V pdf Cut formulas 30)"`, `$V wait "30 pages, 1 Chapter"`, `$V click button "Start Cut"`, `$V click text "30 pp."`, `$V wait "Pages that may have errors"`, `$V compose kill convex`, `$V compose start convex` and `$V gone "Reading the pages with maths" 60`. It carries on by itself.

## Gotchas

- The scripted model takes two seconds for a page, and five pages are read at once. It refuses a page that is wider than it is high.
- While reading is paused, it can take half a minute to go on.
- After Convex is stopped, it can need half a minute to start.
- The scripted model never runs out of its allowance. Only the tests cover that, and that a reply goes ahead of the pages.
