# Main screen: layout prototype

PROTOTYPE, throwaway. Built 2026-12-24 to answer: how should the main screen fit together?

Open `index.html` in a browser. The black bar switches layout (`?variant=A` to `D`) and between desktop and phone width (`&phone=1`). Sending an empty message uses a sample answer.

| Layout | What is the page | Verdict |
| --- | --- | --- |
| A, Thread first | The Thread, with one panel for the book or the Concepts | The base of D |
| B, Book first | The book, with Concepts in its contents and margin and the Thread docked | No: a Project from a goal alone has no book |
| C, Map first | The Concept Map, with each Thread opening on its own | No: the map stands between the Learner and the Thread |
| D, the mix | A, plus B's marks on the page, C's map inside the Concepts tab, and C's quoted lines in the Thread on a phone | **Chosen by the Learner** |

## What building it showed

- **A textbook page is too small on a phone.** Judson's text comes out at 7 to 8 px on a 390 px screen. Enlarging on tap makes it readable but needs sideways scrolling.
- **Links between chapters clutter the map.** Drawn only for the selected Concept, it stays readable at 23 Concepts in three chapters.
- **Links already implied by others can be left out.** If A leads to B and B leads to C, a direct line from A to C adds clutter and no order.
- **The map fits a panel about 600 px wide** at four Concepts across, with names on up to four lines.
- **A review with the book open shows the answers**, so starting one closes the book.
- **Three columns need about 1,180 px.** Below that, the left column folds behind a menu button.

## What was checked

Screenshots at 1440, 1100, 820 and 390 px, and 1,200 random clicks on each layout at 1440, 1000 and 390 px, all in Firefox. No errors, no sideways overflow of the whole page. Not tried on a real phone or in another browser.

## What is real and what isn't

- Real: Concepts, Parts and links, extracted earlier from Judson chapters 6, 10 and 11. A few links between chapters were attached by hand. The mastery estimate is computed with the agreed starting values.
- Made up: the Threads, answers, dates and other Projects. The tutor is a script that accepts any answer as right.

## Files

- `src.html` is the source. `build.py` puts the Concepts and page images into `index.html`. It reads the Concepts from `~/socratic-tutor-materials/`.
- `pages.py` crops the book pages and finds the cited lines.
- The three page images are from Judson, *Abstract Algebra: Theory and Applications* (2022), under the GNU Free Documentation License. Remove them or add the licence text before publishing this branch.
