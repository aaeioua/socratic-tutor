# Concepts

The Learner starts a Chapter. A Thread named after it opens at once and shows the wait, with a button to read the Chapter meanwhile. Then the Thread says how many Concepts are new and how many were already on the map. "See them" lists those of the Chapter, and the Concepts tab lists all of them under their Chapters, with the Chapters not yet started.

## Sub-features

- `concepts-start` starts a Chapter from the Source's page or the Concepts tab.
- `concepts-wait` shows the wait, and opens the book at the Chapter's first page.
- `concepts-list` lists the Concepts in the book's order.
- `concepts-matched` lists what a second Chapter, or a Chapter of a second book, shares with the map, apart from what is new.
- `concepts-details` shows a Concept's Parts, what it needs and what it leads to.
- `concepts-failed` says why it failed and offers to try again.
- `concepts-restart` carries on after Convex is stopped partway.

## How to get to it (user POV)

- On a Source's page, press Start beside a Chapter.
- In a Thread, choose the Concepts tab on the right and press Start beside a Chapter.
- Press Open beside a Chapter that was started, or choose its Thread on the left.

## Driving it with verify.mjs

Preconditions:

- A book's Chapters have been found. Run `$V open /new`, `$V choose "$($V pdf Algebra book 10)"` and `$V wait "10 pages, 2 Chapters"`.

- **Start.** Run `$V proof concepts-source`, `$V click button "Start Rings"`, `$V wait "Finding this Chapter's Concepts"`, `$V click button "Read the Chapter meanwhile"`, `$V proof concepts-finding` and `$V look`. Prints `link "Rings" aria-current=page`, the Thread, and `textbox "Page number" value="9"`, where the book is open.
- **Found.** Run `$V wait "2 new Concepts are on your map."`, `$V click button "See them"`, `$V wait "Idea on page 6"`, `$V proof concepts-new` and `$V look`. Prints `New`, `Idea on page 5` and `Idea on page 6`. Run `$V click button "All Concepts"`, `$V proof concepts-list` and `$V look`. Prints `button "Start Groups"`, `link "Open the Thread on Rings"`, `button "Idea on page 5"` and `button "Idea on page 6"`.
- **Details.** Run `$V click button "Idea on page 5"`, `$V wait "Can explain the idea on page 5."`, `$V proof concepts-details` and `$V look`. Prints `Parts`, `what it says`, `why it holds`, `Needs`, `The first idea from Groups`, `Leads to` and `Idea on page 6`. Run `$V click button "Idea on page 6"`, `$V wait "Can explain the idea on page 6."`, `$V click button "All Concepts"` and `$V look`. Prints `button "Start Groups"`: the list is back.
- **Failed.** Run `$V click button "Start Groups"`, `$V wait "Finding this Chapter's Concepts"`, `$V compose restart app`, `$V wait "haven't been found"`, `$V proof concepts-failed`, `$V click button "Try again now"` and `$V wait "1 already on your map, 1 new."`. The Thread on Groups said why it failed.
- **Matched.** Run `$V click button "See them"`, `$V proof concepts-matched` and `$V look`. Prints `Already on your map`, `Idea on page 5`, `New` and `Idea on page 4`. Run `$V click button "Idea on page 5"` and `$V look`. Prints `Needs` and `Idea on page 4`. Prints no `The first idea`. Run `$V click button "Groups"`, `$V click button "All Concepts"` and `$V look`. Prints `link "Open the Thread on Groups"`.
- **Order.** Groups was found later. Run `$V proof concepts-both` and `$V look`. Prints `link "Open the Thread on Groups"`, `button "Idea on page 4"`, `link "Open the Thread on Rings"` and `button "Idea on page 6"`.
- **Open.** Run `$V click link "Open the Thread on Rings"`, `$V wait "2 new Concepts are on your map."` and `$V look`. Prints `link "Rings" aria-current=page`. Run `$V click link "Groups"`, `$V wait "1 already on your map, 1 new."` and `$V look`. Prints `link "Groups" aria-current=page`.
- **Saved.** Run `$V rows concepts`. Prints `"name": "Idea on page 4"`, `"name": "Idea on page 6"` and `"name": "Idea on page 5"`. Run `$V rows links | head -2`. Prints `"prerequisite": { "concept":`. Prints no `The first idea`.
- **Second book.** Run `$V click link "Add a Source"`, `$V choose "$($V pdf Another book 10)"`, `$V wait "10 pages, 2 Chapters"`, `$V click button "Start Rings"`, `$V wait "1 already on your map, 1 new."`, `$V click button "See them"` and `$V proof concepts-second-book`. The picture shows a Concept from the first book as already on the map.
- **Stopped partway.** Run `$V open /new`, `$V choose "$($V pdf Cut book 10)"`, `$V wait "10 pages, 2 Chapters"`, `$V click button "Start Rings"`, `$V wait "Finding this Chapter's Concepts"`, `$V compose kill convex`, `$V compose start convex` and `$V wait "2 new Concepts are on your map." 60`. It carries on by itself.

## Gotchas

- The scripted model names a Concept after the page's place in the file, so the Concepts of Rings, pp. 9–10, are on pages 5 and 6.
- The wait lasts four seconds, so run what comes after `Start` in one line.
- After Convex is stopped, it can need half a minute to start.
