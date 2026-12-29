# Citations

A page number in a reply can be pressed. A text has the nearest heading in its place. The page opens beside the Thread, with the lines that the tutor cites highlighted, so that the Learner can check it at a glance. The Thread stays where it was. On a phone it opens the quoted lines under it, inside the Thread. They lead on to the page's text, and from there the original is one tap away. What the number is, and when it is corrected or left out, is in [Lookups](lookups.md).

## Sub-features

- `citation-open` opens the page in the right panel, also if that is closed, and scrolls to the highlighted lines.
- `citation-again` goes back to the lines after the Learner has turned the page.
- `citation-no-place` opens the page without a highlight if the words aren't on it.
- `citation-book` opens the right one of two books.
- `citation-lines` opens and closes the quoted lines on a phone.
- `citation-text` opens the page's text on a phone, at the cited words.
- `citation-heading` shows a heading in place of a number, and opens a text at the cited words.
- `citation-epub` opens an EPUB's own page at the cited words.
- `citation-original` goes from the text to the original page and back, and enlarges it.

## How to get to it (user POV)

- Press the page number, or the heading of a text, after a sentence of the tutor's.

## Driving it with verify.mjs

Preconditions:

- The sample is loaded and open. Run `$V compose exec -T app load-sample`, `$V open /`, `$V click link "Abstract Algebra (sample)"` and `$V wait "9 new concepts are on your map."`.
- The tutor has cited two pages. Run `$V send "What is a normal subgroup?" "$($V find '{"search": ["normal subgroup"]}')" "$($V turn asks_fact 'Its cosets agree [p. 125 "the right and left cosets are precisely the same"]. It has an index [p. 74 "words that are not on this page"].')"`, `$V reply "Its cosets agree (p. 125). It has an index (p. 74)."` and `$V finished`.

- **Open.** Run `$V click button "Close the panel"`, `$V click button "(p. 125)"`, `sleep 2`, `$V proof citation-open` and `$V look`. Prints `textbox "Page number" value="125"`. The picture shows one line highlighted, which ends in "the right and left cosets are precisely the same."
- **Again.** Run `$V click button "Next page"`, `sleep 1`, `$V click button "(p. 125)"`, `sleep 2`, `$V proof citation-again` and `$V look`. Prints `textbox "Page number" value="125"`. The picture shows the same line highlighted.
- **No place.** Run `$V click button "(p. 74)"`, `sleep 2`, `$V proof citation-no-place` and `$V look`. Prints `textbox "Page number" value="74"`. The picture shows the page without a highlight.
- **Dark.** Run `$V click radio Dark`, `$V click button "(p. 125)"`, `sleep 2`, `$V proof citation-dark` and `$V click radio Auto`. The picture shows the highlighted line as easy to read as in light.
- **Lines on a phone.** Run `$V resize 390 844`, `$V open /`, `$V click link "Abstract Algebra (sample)"`, `$V click button "(p. 125)"`, `$V wait "Read the page"`, `$V proof citation-lines` and `$V look`. Prints `p. 125` and `button "(p. 125)" aria-expanded=true`. The picture shows a box under the reply's paragraph, with "the right and left cosets are precisely the same" marked. Run `$V click button "(p. 125)"` and `$V gone "Read the page"`. The lines are closed.
- **No lines on a phone.** Run `$V click button "(p. 74)"` and `$V wait "weren't found"`. It says so. Run `$V look`. Prints `button "Read the page"`.
- **Text.** Run `$V click button "(p. 125)"`, `$V click button "Read the page"`, `$V wait "Factor groups may be studied"`, `$V proof citation-text` and `$V look`. Prints `button "Original"` and `textbox "Page number" value="125"`. The picture shows large text with typeset formulas, and the same words marked.
- **Original.** Run `$V click button "Original"`, `sleep 2` and `$V proof citation-original`. The picture shows the whole page with one line highlighted. Run `$V click button "Enlarge"`, `sleep 1` and `$V proof citation-enlarged`. The picture shows part of the page, larger and sharp. Run `$V click button "Text"` and `$V wait "Factor groups may be studied"`. The text is back.
- **Text in dark.** Run `$V click button "Close the panel"`, `$V click button "Open the menu"`, `$V click radio Dark`, `$V back`, `sleep 1`, `$V wait "Read the page"`, `$V proof citation-lines-dark`. The picture shows the marked words as easy to read as in light. Run `$V click button "Read the page"`, `sleep 1` and `$V proof citation-text-dark`. The picture shows the marked words as easy to read as in light.
- **Wide again.** Run `$V resize 1400 900`, `$V open /`, `$V click radio Auto` and `$V look`. Prints `radio "Auto" checked`.
- **A heading.** Run `$V open /new`, `$V choose "$($V notes Written)"`, `$V wait "Markdown, 2 chapters"`, `$V click link "New thread"`, `$V send "Hi" "$($V find '{"search": ["order subgroup divides"]}')" "$($V turn other 'It divides [p. 1 "order of a subgroup divides"].')"`, `$V reply "It divides (Orders)."` and `$V finished`. The heading is in the number's place.
- **The words in a text.** Run `$V click button "(Orders)"`, `$V wait "The order of a"`, `sleep 1`, `$V proof citation-heading` and `$V eval "document.querySelector('[aria-label=\"The text\"] mark').textContent"`. Prints `order of a`. The picture shows the marked words in the typeset text.
- **The words in an EPUB.** Run `$V open /new`, `$V choose "$($V epub Modern)"`, `$V wait "EPUB, 2 chapters"`, `$V click link "New thread"`, `$V send "Hi" "$($V find '{"search": ["order subgroup divides"]}')" "$($V turn other 'It divides [p. 1 "order of a subgroup divides"].')"`, `$V reply "It divides (Groups)."`, `$V finished`, `$V click button "(Groups)"`, `$V wait "Next page"`, `sleep 1`, `$V proof citation-epub` and `$V eval "document.querySelector('iframe').contentDocument.querySelector('mark').textContent"`. Prints `order of a subgroup divides`. The picture shows the marked words beside a fraction.

## Gotchas

- The highlight is a drawing over a drawing, so `look` doesn't print it. Open the pictures.
- `verify.mjs` has no touch screen. `tests/browser/page-text.test.ts` covers the phone's way with a touch screen, two books, hostile text and a page that has been read closely.
- Citations in a Project with two books, words over a line break and the panel's scrolling are in `tests/browser/citation.test.ts`.
- A sample that was loaded before Citations could be opened has no places to highlight. `load-sample` adds a new one.
