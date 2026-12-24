# Chapters

Once a book's text is read, the app finds its Chapters with one request to the model. The Source's page shows both steps while they run, then the Chapters with their printed pages. The contents, answers, index and other pages are folded away.

## Sub-features

- `chapters-found` lists the Chapters, and the rest folded away.
- `chapters-single` makes a Source without a contents list one Chapter, or several if it is over 40 pages.
- `chapters-waiting` shows a first guess and the reason while no model can answer.
- `chapters-restart` carries on after Convex is stopped partway.

## How to get to it (user POV)

- Add a Source or start a Project from a PDF, and stay on the page that opens.
- Choose a Source in the left column.

## Driving it with verify.mjs

Preconditions:

- `$V open /new`.

- **Found.** Run `$V choose "$($V pdf Algebra book 10)"`, `$V wait "Finding the Chapters…"`, `$V proof chapters-finding`, `$V wait "10 pages, 2 Chapters"` and `$V proof chapters-found`. Groups is pp. 7–8 and Rings pp. 9–10.
- **Folded away.** Run `$V eval 'document.querySelector("details").open = true'` and `$V proof chapters-unfolded`. Preface, Answers and Index are there.
- **Saved.** Run `$V rows chapters` and `$V rows passages`. The parts agree with the page, and no passage is from pages 7 to 10 of the file.
- **One Chapter, and many.** Run `$V click link "Add a Source"`, `$V choose "$($V pdf Paper)"`, `$V wait "3 pages, 1 Chapter"`, `$V click link "Add a Source"`, `$V choose "$($V pdf Long text 90)"` and `$V wait "90 pages, 3 Chapters"`.
- **Stopped partway.** Run `$V click link "Add a Source"`, `$V choose "$($V pdf Cut book 10)"`, `$V wait "Finding the Chapters…"`, `$V compose kill convex`, `$V compose start convex` and `$V wait "10 pages, 2 Chapters"`. It carries on by itself.
- **No model.** Needs `up --model claude`, which is signed out. Run `$V open /new`, `$V choose "$($V pdf Algebra book 10)"`, `$V wait "these Chapters are a first guess"` and `$V proof chapters-signed-out`. All five entries of the outline are Chapters, with the command to sign in. `$V click button "Try again now"` gives the same again.

## Gotchas

- The scripted model takes a second, so look for `Finding the Chapters…` straight after `choose`.
- After Convex is stopped, it can need half a minute to start. If `wait` runs out of time, wait once more.
- The waiting state ends by itself when the allowance returns or the Learner signs in. Only the tests cover that.
