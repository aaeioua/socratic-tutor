# Find Concepts again

If a Chapter's Concepts came out badly, the Learner has them looked for again from the Source's page. It asks first, and says how many stay whatever is found and how many can go. Until it is done, the map stays as it is. A Concept that is found again gets its new pages. One that isn't goes only if the Learner did nothing with it, no Thread is on it and no other Chapter teaches it. Afterwards it says how many are new, stayed and went, until the Learner puts that away.

## Sub-features

- `find-again-ask` says what stays and what can go.
- `find-again-progress` shows that it is under way, also after a restart.
- `find-again-outcome` says what changed, and opens the Chapter's Concepts.

## How to get to it (user POV)

- Choose a Source in the left column. "Find its concepts again…" is in the "…" menu beside each Chapter whose Concepts were found.

## Driving it with verify.mjs

Preconditions:

- A book of three pages has one Chapter, whose three Concepts were found. Run `$V open /new`, `$V choose "$($V pdf Algebra text 3)"`, `$V wait "3 pages, 1 chapter"`, `$V click button "Start Algebra"` and `$V wait "3 new concepts are on your map."`.

- **Asks first.** The second Concept is renamed before that. Run `$V click button "See them"`, `$V click button "Idea on page 2"`, `$V click button "Edit this concept"`, `$V fill "Name" "My own name"`, `$V press Enter`, `$V wait "Renamed. It was"`, `$V click text "3 pp."`, `$V click button "More for Algebra"`, `$V click menuitem "Find its concepts again…"`, `$V wait "The other 2 go if they aren't found again"`, `$V proof find-again-ask` and `$V look`. Prints `That is 1 of its 3 concepts.` and `button "Find them again"`. The picture shows the question over the Source's page.
- **Under way.** Run `$V click button "Find them again"`, `$V wait "Until then, your map stays as it is."` and `$V proof find-again-progress`. The picture shows a box under the Chapter that says so.
- **What changed.** Run `$V wait "2 new, 2 stayed and 1 went." 30`, `$V proof find-again-outcome` and `$V look`. Prints `button "OK"`. The picture shows the three numbers with "See them" and "OK".
- **See them.** Run `$V click button "See them"`, `$V wait "My own name"`, `$V proof find-again-map` and `$V look`. Prints `Idea on page 1` and `My own name`. The picture shows four Concepts beside the Chapter's Thread.
- **The app restarted.** Run `$V click text "3 pp."`, `$V click button "More for Algebra"`, `$V click menuitem "Find its concepts again…"`, `$V click button "Find them again"`, `$V wait "Until then, your map stays as it is."`, `$V compose restart app`, `$V wait "2 new, 2 stayed and 2 went." 60`. It goes on by itself.
- **On a phone.** Run `$V resize 390 844`, `$V open /`, `$V click link "Algebra"`, `$V click button "Open the menu"`, `$V click link "Algebra 3 pp."`, `$V wait "2 new, 2 stayed and 2 went."` and `$V proof find-again-phone`. The picture shows the Chapter's row and the box in full, nothing wider than the screen. Run `$V resize 1400 900` and `$V wait "2 new, 2 stayed and 2 went."`. `2 new, 2 stayed and 2 went.` shows.
- **Put away.** Run `$V click button "OK"` and `$V gone "2 new, 2 stayed and 2 went."`. The box is gone.

## Gotchas

- The scripted model takes four seconds. It says that the first page is about the first Concept on the map, and makes new ones of the others, whatever is there.
- It never fails on a Chapter. Only the tests cover how a pause and a failure show.
