# The other screens: layout prototype

PROTOTYPE, throwaway. Built 2026-12-24 to answer: how do the screens around the Thread look and work?

Open `index.html` in a browser. The black bar switches the arrangement (`?variant=A` to `D`), the screen (`&screen=`) and between desktop and phone width (`&phone=1`).

| Arrangement | Where screens open | Verdict |
| --- | --- | --- |
| A, Pages | Every screen replaces the Thread | No: editing a Concept hides the Thread it came from |
| B, Beside the Thread | Every screen opens in the right panel | No: settings and a book's chapters are cramped beside a Thread they have nothing to do with |
| C, Cards and dialogs | Sources as cards in a Thread, the rest in dialogs | No: a book's chapter list scrolls away in a Thread |
| D, the mix | Pages for Sources, Instructions and settings, the panel for Concepts, a new Thread for starting a chapter | **Chosen by the developer**, from screenshots |

## What building it showed

- **A Part is too long for a one-line box on a phone.** Boxes that grow to two lines fix it.
- **"Something's wrong with this reply" under every reply is noise.** It is written out under the latest one, with a flag on the others.
- **Showing the result of a merge before confirming** needs only the replay that merging does anyway.
- **On a phone the page's title belongs in the top bar**, or it appears twice.
- **A Thread started from a chapter has no Concept yet**, so its header shows the chapter until the first one begins.

## What was checked

- Screenshots of all 18 screens in each arrangement at 1280 and 390 px, looked at mainly for D.
- 900 random clicks in each arrangement at both widths, with no errors and no sideways overflow of the page.
- Every confirmation fits the window at both widths.
- Merge, split, undo, removing and adding Parts, and both kinds of loop gave the status the Concept Map rules ask for.
- All in Firefox. Not tried on a real phone or in another browser, or with a screen reader.

## What is real and what isn't

- Real: Concepts, Parts and links, from Judson chapters 6, 10 and 11, and the mastery estimate.
- Made up: everything else, including amounts, times, the Concepts of chapter 9 and the handwriting. The pairs of Parts in a merge are fixed, not suggested by a model.

## Files

- `src.html` holds the styles and `app.js` the screens. `build.py` joins them with the styles, Concepts and pages of `prototype/main-screen`, expected in `../main-screen-trial/`.
- `shots.mjs` takes the screenshots and checks confirmations. `flows.mjs` tests the logic and clicks at random. Both take the arrangements to run, such as `D`, so they can run at the same time.
- The page images are from Judson, *Abstract Algebra: Theory and Applications* (2022), under the GNU Free Documentation License. Remove them or add the licence text before publishing this branch.
