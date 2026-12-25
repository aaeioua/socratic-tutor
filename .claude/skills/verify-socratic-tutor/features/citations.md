# Citations

A page number in a reply can be pressed. The page opens beside the Thread, with the lines that the tutor cites highlighted, so that the Learner can check it at a glance. The Thread stays where it was. What the number is, and when it is corrected or left out, is in [Lookups](lookups.md).

## Sub-features

- `citation-open` opens the page in the right panel, also if that is closed, and scrolls to the highlighted lines.
- `citation-again` goes back to the lines after the Learner has turned the page.
- `citation-no-place` opens the page without a highlight if the words aren't on it.
- `citation-book` opens the right one of two books.

## How to get to it (user POV)

- Press the page number after a sentence of the tutor's.

## Driving it with verify.mjs

Preconditions:

- The sample is loaded and open. Run `$V compose exec -T app load-sample`, `$V open /`, `$V click link "Abstract Algebra (sample)"` and `$V wait "9 new Concepts are on your map."`.
- The tutor has cited two pages. Run `$V send "What is a normal subgroup?" "$($V find '{"search": ["normal subgroup"]}')" "$($V turn asks_fact 'Its cosets agree [p. 125 "the right and left cosets are precisely the same"]. It has an index [p. 74 "words that are not on this page"].')"`, `$V reply "Its cosets agree (p. 125). It has an index (p. 74)."` and `$V finished`.

- **Open.** Run `$V click button "Close the panel"`, `$V click button "(p. 125)"`, `sleep 2`, `$V proof citation-open` and `$V look`. Prints `textbox "Page number" value="125"`. The picture shows one line highlighted, which ends in "the right and left cosets are precisely the same."
- **Again.** Run `$V click button "Next page"`, `sleep 1`, `$V click button "(p. 125)"`, `sleep 2`, `$V proof citation-again` and `$V look`. Prints `textbox "Page number" value="125"`. The picture shows the same line highlighted.
- **No place.** Run `$V click button "(p. 74)"`, `sleep 2`, `$V proof citation-no-place` and `$V look`. Prints `textbox "Page number" value="74"`. The picture shows the page without a highlight.
- **Dark.** Run `$V click radio Dark`, `$V click button "(p. 125)"`, `sleep 2`, `$V proof citation-dark` and `$V click radio Auto`. The picture shows the highlighted line as easy to read as in light.

## Gotchas

- The highlight is a drawing over a drawing, so `look` doesn't print it. Open the pictures.
- Citations in a Project with two books, words over a line break and the panel's scrolling are in `tests/browser/citation.test.ts`.
- A sample that was loaded before Citations could be opened has no places to highlight. `load-sample` adds a new one.
