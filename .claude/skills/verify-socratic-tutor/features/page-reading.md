# Page reading

When the Learner starts a Chapter, a second model reads its scanned pages and its pages with maths, tables or figures, while the Concepts are found. The Source's page shows how far it has got. A page that can't be read well twice is listed there, and marked in the book, so that the Learner checks the original. They can have a page or a whole started Chapter read again, with the model for reading pages or the one for tutoring. The old text stays until the new one is there.

## Sub-features

- `reading-progress` counts the pages that have been read.
- `reading-errors` lists the pages that may have errors, each opening the book.
- `reading-mark` says so above such a page in the book.
- `reading-again-page` has a page that may have errors read again, from the Source's page or in the book, where a phone has it too.
- `reading-again-chapter` has a started Chapter read again, after saying how many pages that is.
- `reading-restart` carries on after the app is restarted, or Convex stopped partway.

## How to get to it (user POV)

- Start a Chapter, then choose its Source in the left column.
- Open a page in the book. "Read it again" is above it, on a phone as a sign.
- On the Source's page, "Read it again" is beside a page that may have errors, and "Read its pages again…" is in the "…" menu of a started Chapter.

## Driving it with verify.mjs

Preconditions:

- A book with formulas on every page has one Chapter, not started. Run `$V open /new`, `$V choose "$($V pdf Algebra formulas 30)"` and `$V wait "30 pages, 1 chapter"`.

- **Progress.** Run `$V click button "Start Algebra"`, `$V click text "30 pp."`, `$V wait "Reading the pages with maths"`, `$V proof reading-progress` and `$V wait "of 30 pages"`. The count is out of 30 pages.
- **The app restarted.** Run `$V compose restart app` and `$V wait "of 30 pages" 60`. It goes on by itself, from where it was.
- **Pages with errors.** Run `$V wait "Pages that may have errors"`, `$V gone "Reading the pages with maths" 60`, `$V proof reading-errors` and `$V look`. Prints `button "p. 6"`, the second page of the file. Prints no `button "p. 5"` or `button "p. 7"`.
- **Mark in the book.** Run `$V click button "p. 6"`, `$V wait "couldn't read this page well"` and `$V proof reading-mark`. Run `$V click button "Next page"` and `$V gone "couldn't read this page well"`. The mark is gone.
- **Saved.** The rows are the newest first. Run `$V rows pages`. Prints `"n": 30`, `"status": "read"`, `"vision":`, `"n": 2` and `"status": "may_have_errors"`.
- **Asks which model.** Run `$V click text "30 pp."`, `$V click button "Read p. 6 again"`, `$V wait "The model that is set for tutoring."`, `$V proof reading-again-page` and `$V look`. Prints `With Haiku 5.5` and `With Sonnet 5.6`. The picture shows the two models under the button beside "p. 6".
- **A page read again.** Run `$V click text "With Sonnet 5.6"`, `$V wait "Being read again"` and `$V gone "Pages that may have errors"`. The page isn't marked any more.
- **In the book.** Run `$V click button "Read"`, `$V click button "Read it again"`, `$V click text "With Haiku 5.5"`, `$V wait "This page is being read again."`, `$V proof reading-again-book` and `$V gone "This page is being read again."`. The picture shows the note above the page, which is still there.
- **A Chapter read again.** Run `$V click text "30 pp."`, `$V click button "More for Algebra"`, `$V click menuitem "Read its pages again…"`, `$V wait "This reads 30 pages"`, `$V click text "Sonnet 5.6"`, `$V wait "The model that is set for tutoring."`, and `$V proof reading-again-chapter`. The picture shows how many pages it is and which model is chosen. Run `$V click button "Read again"`, `$V wait "Reading pages again"`, `$V proof reading-again-progress` and `$V wait "of 30 pages"`. The picture shows how far the reading has got. Run `$V gone "Reading pages again" 60`. All are read.
- **On a phone.** Run `$V resize 390 844`, `$V open /`, `$V click link "Algebra"`, `$V click button "Open the menu"`, `$V click link "Algebra 30 pp."`, `$V wait "pp. 5–34"` and `$V proof reading-again-phone-source`. The picture shows the Chapter's row in full, nothing wider than the screen. Run `$V click button "Read"`, `$V wait "which the stronger model has read"`, `$V click button "Read it again"`, `$V wait "With Sonnet 5.6"` and `$V proof reading-again-phone`. The picture shows the page's text with the two models over it, nothing wider than the screen. Run `$V click text "With Haiku 5.5"`, `$V wait "This page is being read again."` and `$V wait "and some words around it"`. The new text is there. Run `$V resize 1400 900` and `$V look`. Prints `button "Read it again"`.
- **Saved again.** Run `$V rows pages`. Prints `which the stronger model has read`.
- **Stopped partway.** Run `$V open /new`, `$V choose "$($V pdf Cut formulas 30)"`, `$V wait "30 pages, 1 chapter"`, `$V click button "Start Cut"`, `$V click text "30 pp."`, `$V wait "Pages that may have errors"`, `$V compose kill convex`, `$V compose start convex` and `$V gone "Reading the pages with maths" 60`. It carries on by itself.

## Gotchas

- The scripted model takes two seconds for a page, and five pages are read at once. It refuses a page that is wider than it is high, but the one for tutoring reads that too.
- After Convex is stopped, it can need half a minute to start.
- The scripted model never runs out of its allowance. Only the tests cover that and how a pause shows, and that a reply goes ahead of the pages.
