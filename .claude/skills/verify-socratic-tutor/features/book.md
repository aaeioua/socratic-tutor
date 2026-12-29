# Book

The Learner reads a Source's original pages in the right panel, beside the Thread. A large book opens as fast as a small one. On a phone the book opens as text, with the original one tap away. A Markdown or text file opens as typeset text, one Chapter at a time. An EPUB opens as its own pages, one at a time. A web page opens as the copy that was saved of it. Beside each of them, a mark shows where a Concept is introduced and how the Learner stands with it.

## Sub-features

- `book-open` opens a Source from its page, or the Project's book from the panel.
- `book-turn` goes to the next or previous page.
- `book-number` shows the page's printed number, and goes to the one that is typed.
- `book-early` opens a book before its text has been read.
- `book-place` comes back to the same page after closing the panel or reloading.
- `book-cut-off` waits for a page while Convex is stopped.
- `book-text` shows a page's text on a phone, and how far it can be trusted.
- `book-headings` reads a Markdown or text file, and goes to one of its headings.
- `book-epub` reads an EPUB's own pages, goes on to the next, follows a link in the book and comes back.
- `book-web` reads the saved copy of a web page, and shows where a link in it leads.
- `book-marks` shows a mark wherever a Concept is introduced, opens the Concept and comes back to the same place.

## How to get to it (user POV)

- Choose a Source in the left column, then `Read`.
- Open the right panel in a Thread. Its `Book` tab shows the book last read, or else the Project's first.

## Driving it with verify.mjs

Preconditions:

- A new Project is open. Run `$V project "Book"`.

- **Turn pages.** A made-up PDF's first page is numbered 5. Run `$V click button "Next page"`, `sleep 1`, `$V proof book-turned` and `$V look`. Prints `textbox "Page number" value="6"`. Run `$V click button "Previous page"`, `sleep 1` and `$V look`. Prints `textbox "Page number" value="5"`.
- **Go to a number.** The file has three pages. Run `$V fill "Page number" 7`, `$V press Enter`, `sleep 1` and `$V look`. Prints `textbox "Page number" value="7"` and `button "Next page" disabled`.
- **No such number.** Run `$V fill "Page number" 99`, `$V press Enter` and `$V wait "No page is numbered 99."`. The panel says so.
- **Same page again.** Run `$V click button "Close the panel"`, `$V click button "Open the book and concepts"`, `sleep 1` and `$V look`. Prints `textbox "Page number" value="7"`. Run `$V eval 'location.reload()'`, `sleep 3` and `$V look`. Prints `textbox "Page number" value="7"`.
- **On a phone.** Run `$V resize 390 844`, `$V eval 'location.reload()'`, `sleep 2`, `$V click button "Open the book and concepts"`, `$V wait "straight from the PDF"`, `$V proof book-text` and `$V look`. Prints `button "Original"`, `textbox "Page number" value="7"` and `button "Next page" disabled`. The picture shows the page's text under a line that says formulas may be wrong. Run `$V resize 1400 900`, `$V eval 'location.reload()'`, `sleep 2` and `$V look`. Prints `textbox "Page number" value="7"`. Prints no `button "Original"`.
- **Before it is read.** Run `$V click link "Add a source"`, `$V choose "$($V pdf Long text 4000)"`, `$V click button "Read"`, `$V fill "Page number" 9`, `$V press Enter`, `$V wait "The page numbers aren't known until the book has been read."` and `$V proof book-early`. The picture shows the first page drawn.
- **Convex stopped.** Run `$V click link "Add a source"`, `$V choose "$($V pdf Heavy heavy 6)"`, `$V click button "Read"`, `sleep 2`, `$V compose kill convex`, `$V click button "Next page"`, `$V click button "Next page"`, `$V click button "Next page"`, `sleep 5` and `$V proof book-cut-off`. The picture shows the old page, faded. Run `$V compose start convex`, `sleep 20` and `$V proof book-back`. The picture shows the line of page 8, which came by itself.
- **A text.** Run `$V click link "Add a source"`, `$V choose "$($V notes Written)"`, `$V wait "Markdown, 2 chapters" 90`, `$V click button "Read"`, `$V wait "The order of a"`, `$V proof book-headings` and `$V look`. Prints `button "Back in the text" disabled`. The picture shows typeset maths, a table and code.
- **To a heading.** Run `$V pick "Go to a heading" Rings`, `$V wait "[Picture: A circle]"`, `$V proof book-heading` and `$V look`. Prints `button "On in the text" disabled`. The picture has "Rings" at the top of the text. Run `$V eval document.title`. Prints `Socratic Tutor`.
- **Where they left off.** Run `$V eval 'location.reload()'`, `sleep 2` and `$V look`. Prints `button "On in the text" disabled`.

- **An EPUB.** Run `$V click link "Add a source"`, `$V choose "$($V epub Modern)"`, `$V wait "EPUB, 2 chapters"`, `$V click button "Read"`, `$V wait "Next page"`, `sleep 1`, `$V proof book-epub` and `$V look`. Prints `button "Previous page of the book" disabled`. The picture shows a fraction, a red square and a link.
- **A link in the book.** Run `$V eval 'document.querySelector("iframe").contentDocument.querySelector("a").click()'`, `sleep 1`, `$V proof book-epub-link` and `$V look`. Prints `button "Back to where the link was"` and `button "Next page of the book" disabled`. The picture has "Ideals" at the top of the page, or as far up as it goes. Run `$V click button "Back to where the link was"`, `sleep 1` and `$V look`. Prints `button "Previous page of the book" disabled`.
- **A web page.** This fetches one from Wikipedia. Run `$V click link "Add a source"`, `$V fill "Or paste the address of a web page" "https://en.wikipedia.org/wiki/Quotient_group"`, `$V click button "Add the page"`, `$V wait "Web page, 1 chapter" 60`, `$V click button "Read"`, `$V wait "Saved on"`, `sleep 2` and `$V look`. Prints `link "https://en.wikipedia.org/wiki/Quotient_group"`.
- **To a heading in it.** Run `$V pick "Go to a heading" "Complex integer roots"`, `sleep 1` and `$V proof book-web`. The picture shows that heading at the top, a circle with coloured points and typeset maths.
- **A link in it.** Run `$V eval 'document.querySelector("iframe").contentDocument.querySelector("a").click()'`, `$V wait "https://en.wikipedia.org/wiki/Mathematics"` and `$V look`. Prints `link "Open"` and `button "Close the link"`.
- **Marks beside a page.** Run `$V resize 1400 900`, `$V compose exec -T app load-sample`, `$V open /`, `$V click link "Abstract Algebra (sample)"`, `$V fill "Page number" 76`, `$V press Enter`, `$V click button "Lagrange's Theorem: Not started"`, `$V click button "I know this"`, `$V wait "Mastered on your own word."`, `$V click button "The book"`, `sleep 1`, `$V proof book-marks` and `$V look`. Prints `textbox "Page number" value="76"` and `button "Lagrange's Theorem: Mastered"`. The picture shows a green mark with a tick left of the page beside Theorem 6.10, and two empty circles.
- **Marks beside an EPUB.** Run `$V project "Marks"`, `$V click link "Add a source"`, `$V choose "$($V epub Marked)"`, `$V wait "EPUB, 2 chapters"`, `$V click button "Start Groups"`, `$V wait "on your map." 60`, `$V click link "Marked EPUB"`, `$V click button "Read"`, `$V wait "Next page"`, `sleep 1`, `$V proof book-marks-epub` and `$V look`. Prints `button "Idea on page 1: Not started"`. The picture shows a mark left of the text, beside its first line.

## Gotchas

- The page is a drawing, so `wait` can't find the book's words. Open the picture of a `proof`.
- Most made-up PDFs can be read to the end while Convex is stopped. The pages of a `heavy` one are fetched one by one.
- To try a real book, `choose` Hungerford from `~/socratic-tutor-materials/textbooks/`. The first page should be there about a second after `Read`. Once the text is read, 237 is the first page of chapter 8. Don't publish its screenshots.
- The place is kept in the browser. A new `up` has a new browser.
- A Source that can't be read has no `Read`, and the panel passes it over.
