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

- **Start.** Run `$V proof concepts-source`, `$V click button "Start Rings"`, `$V wait "Finding this Chapter's Concepts"`, `$V click button "Read the Chapter meanwhile"` and `$V proof concepts-finding`. The Thread is named Rings, and the book is open at 9.
- **Found.** Run `$V wait "2 new Concepts are on your map."`, `$V click button "See them"`, `$V wait "Idea on page 6"` and `$V proof concepts-new`. Both are under New. Run `$V click button "All Concepts"` and `$V proof concepts-list`. They are under Rings, and Groups has Start.
- **Details.** Run `$V click button "Idea on page 5"`, `$V wait "Can explain the idea on page 5."` and `$V proof concepts-details`. It has two Parts, needs "The first idea" from Groups, and leads to Idea on page 6. Run `$V click button "Idea on page 6"`, `$V wait "Can explain the idea on page 6."` and `$V click button "All Concepts"`. The list is back.
- **Failed.** Run `$V click button "Start Groups"`, `$V wait "Finding this Chapter's Concepts"`, `$V compose restart app`, `$V wait "haven't been found"`, `$V proof concepts-failed`, `$V click button "Try again now"` and `$V wait "1 already on your map, 1 new."`. The Thread on Groups said why it failed.
- **Matched.** Run `$V click button "See them"` and `$V proof concepts-matched`. Idea on page 5 is already on the map, and Idea on page 4 is new. Run `$V click button "Idea on page 5"` and `$V look`. It needs Idea on page 4, no longer "The first idea" from Groups. Run `$V click button "Groups"` and `$V click button "All Concepts"`.
- **Order.** Run `$V proof concepts-both`. Groups and its Concepts come before Rings, though they were found later.
- **Open.** Run `$V click link "Open the Thread on Rings"`, `$V look`, `$V click link "Groups"` and `$V look`. Each shows its Thread as the current one on the left.
- **Saved.** Run `$V rows concepts` and `$V rows links`. They agree with the page.
- **Second book.** Run `$V click link "Add a Source"`, `$V choose "$($V pdf Another book 10)"`, `$V wait "10 pages, 2 Chapters"`, `$V click button "Start Rings"`, `$V wait "1 already on your map, 1 new."`, `$V click button "See them"` and `$V proof concepts-second-book`. The Concept already on the map comes from the first book.
- **Stopped partway.** Run `$V open /new`, `$V choose "$($V pdf Cut book 10)"`, `$V wait "10 pages, 2 Chapters"`, `$V click button "Start Rings"`, `$V wait "Finding this Chapter's Concepts"`, `$V compose kill convex`, `$V compose start convex` and `$V wait "2 new Concepts are on your map."`. It carries on by itself.

## Gotchas

- The scripted model names a Concept after the page's place in the file, so the Concepts of Rings, pp. 9–10, are on pages 5 and 6.
- The wait lasts four seconds, so run what comes after `Start` in one line.
- After Convex is stopped, it can need half a minute to start. If `wait` runs out of time, wait once more.
