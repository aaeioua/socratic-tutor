# Say that a match is not the same

A Chapter that is started later can be matched to a Concept that is on the map already. If the app was wrong, "Not the same" has the Chapter's version become a Concept of its own. It is beside each match under "See them", and in the Concept's details under "Taught in", beside the Chapter. A model writes the new Concept, so there is a wait. After that the new one has the Chapter's pages and no answers, and the old one keeps the rest. "Undo", where the old one is edited, has them matched again.

## Sub-features

- `not-the-same-offered` shows the button beside a match, and beside no other Chapter or Concept.
- `not-the-same-wait` shows the wait.
- `not-the-same-done` lists both Concepts, and the Chapter's counts follow.
- `not-the-same-refused` says to merge the two once the new one was answered.
- `not-the-same-undone` has the match back.
- `not-the-same-phone` is a Concept's details at phone width.

## How to get to it (user POV)

- In the Thread of a Chapter with Concepts that were already on the map, press "See them".
- Open a Concept in the Concepts tab, and go down to "Taught in".

## Driving it with verify.mjs

Preconditions:

- A second Chapter shares a Concept with the first. Run `$V open /new`, `$V choose "$($V pdf Matched book 10)"`, `$V wait "10 pages, 2 Chapters"`, `$V click button "Start Rings"`, `$V wait "2 new Concepts are on your map."`, `$V click tab "Concepts"`, `$V click button "Start Groups"` and `$V wait "1 already on your map, 1 new."`.

- **Offered.** Run `$V click button "See them"`, `$V wait "Already on your map"`, `$V proof not-the-same-offered` and `$V look`. Prints `Idea on page 5` and `button "Not the same: Idea on page 5"`. Prints no `Not the same: Idea on page 4`. The picture shows the button in the row of the one match.
- **In the details.** Run `$V click button "Idea on page 5"`, `$V wait "Taught in"` and `$V look`. Prints `Taught in`, `Rings`, `Groups` and `button "Not the same: Groups"`. Prints no `Not the same: Rings`.
- **The wait.** It still shows if the Learner looks at something else meanwhile. Run `$V click button "Not the same: Groups"`, `$V click button "Groups"`, `$V wait "Writing this Chapter's own version"` and `$V proof not-the-same-wait`. The picture shows the wait under the match, with its button greyed out.
- **Done.** Run `$V wait "2 new Concepts are on your map."`, `$V proof not-the-same-done` and `$V look`. Prints `New`, `Idea on page 4` and `Another idea on page 3`. Prints no `Already on your map`.
- **Both.** Run `$V click button "Another idea on page 3"`, `$V wait "Can explain the other idea on page 3."` and `$V look`. Prints `Not started`, `what it means`, `where it is used`, `Taught in`, `Groups`, `Leads to` and `Idea on page 4`. Run `$V click button "Groups"`, `$V click button "All Concepts"`, `$V click button "Idea on page 5"`, `$V wait "is a Concept of its own now."` and `$V look`. Prints `Taught in` and `Rings`. Prints no `Not the same`.
- **Undone.** Run `$V click button "Edit this Concept"`, `$V wait "“Another idea on page 3” is a Concept of its own now."`, `$V click button "Undo"`, `$V wait "1 already on your map, 1 new."`, `$V click button "Idea on page 5"`, `$V wait "Not the same"`, `$V proof not-the-same-undone` and `$V look`. Prints `button "Not the same: Groups"`.
- **Answered.** Run `$V click button "Not the same: Groups"`, `$V wait "2 new Concepts are on your map."`, `$V click button "All Concepts"`, `$V click button "Another idea on page 3"`, `$V click button "I know this"`, `$V wait "Mastered on your own word."`, `$V click button "All Concepts"`, `$V click button "Idea on page 5"`, `$V click button "Edit this Concept"`, `$V click button "Undo"`, `$V wait "Merge it into “Idea on page 5” instead."` and `$V proof not-the-same-refused`. The picture shows why beside "Undo".
- **On a phone.** The panel is still open, where the Concept was edited. Run `$V click link "Add a Source"`, `$V choose "$($V pdf Second book 10)"`, `$V wait "10 pages, 2 Chapters"`, `$V click button "Start Rings"`, `$V wait "1 already on your map, 1 new."`, `$V resize 390 844`, `$V click button "Idea on page 5"`, `$V wait "Taught in"`, `$V eval "document.querySelector('[aria-label^=\"Not the same\"]').scrollIntoView({ block: 'center' })"` and `$V proof not-the-same-phone`. The picture shows the Chapters with their books, the button beside the last, and nothing wider than the screen. Run `$V resize 1400 900`, `$V open /` and `$V wait "Matched"`. `Matched` shows.
- **Saved.** Run `$V rows log`. Prints `"does": "unmatch"`. Prints `"does": "rematch"`.

## Gotchas

- The scripted model names the new Concept after the first page that was matched, and takes three seconds. So run what comes after "Not the same" in one line.
- If no model can answer, the reason shows in place of the wait, and the button says "Try again". The scripted model always answers here, so tests cover that.
