# Book

The Learner reads a Source's original pages in the right panel, beside the Thread. A large book opens as fast as a small one.

## Sub-features

- `book-open` opens a Source from its page, or the Project's book from the panel.
- `book-turn` goes to the next or previous page.
- `book-number` shows the page's printed number, and goes to the one that is typed.
- `book-early` opens a book before its text has been read.
- `book-place` comes back to the same page after closing the panel or reloading.
- `book-cut-off` waits for a page while Convex is stopped.

## How to get to it (user POV)

- Choose a Source in the left column, then `Read`.
- Open the right panel in a Thread. Its `Book` tab shows the book last read, or else the Project's first.

## Driving it with verify.mjs

Preconditions:

- A new Project is open. Run `$V project "Book"`.

- **Turn pages.** Run `$V click button "Next page"`, `sleep 1`, `$V proof book-turned`, `$V click button "Previous page"`, `sleep 1` and `$V look`. Prints `Page number` with 5, the number on a made-up PDF's first page. The proof has 6.
- **Go to a number.** Run `$V fill "Page number" 7`, `$V press Enter`, `sleep 1` and `$V look`. Prints `Page number` with 7, and `Next page` as disabled, because the file has three pages.
- **No such number.** Run `$V fill "Page number" 99`, `$V press Enter` and `$V wait "No page is numbered 99."`. The page stays.
- **Same page again.** Run `$V click button "Close the panel"`, `$V click button "Open the book and Concepts"`, `sleep 1`, `$V look`, `$V eval 'location.reload()'`, `sleep 3` and `$V look`. Prints `Page number` with 7 both times.
- **Before it is read.** Run `$V click link "Add a Source"`, `$V choose "$($V pdf Long text 4000)"`, `$V click button "Read"`, `$V fill "Page number" 9`, `$V press Enter`, `$V wait "The page numbers aren't known until the book has been read."` and `$V proof book-early`. The proof's picture has the first page drawn.
- **A real book.** Run `$V click link "Add a Source"`, `$V choose` with Hungerford from `~/socratic-tutor-materials/textbooks/`, `$V click button "Read"`, `sleep 1` and `$V proof book-real`. Prints where the picture is. It has the first page, about a second after `Read`. Once the text is read, 237 is the first page of chapter 8.
- **Convex stopped.** With Hungerford open, run `$V compose kill convex`, `$V click button "Next page"` three times, `sleep 5` and `$V proof book-cut-off`. Then run `$V compose start convex`, `sleep 10` and `$V proof book-back`. The first picture has the old page, faded. The second has the new one, which came by itself.

## Gotchas

- The page is a drawing, so `wait` can't find the book's words. Open the picture of a `proof`.
- A small PDF can be read to the end while Convex is stopped. Use Hungerford for that.
- Don't publish Hungerford's screenshots.
- The place is kept in the browser. A new `up` has a new browser.
- A Source that can't be read has no `Read`, and the panel passes it over.
