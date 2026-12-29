# Choose the book a Concept is taught from

When Chapters of several books teach the same Concept, its details say under "Taught from" which book the tutor uses. Until the Learner chooses, that is the one whose Chapter was started last. "Use this book" has the tutor use another from the next message in every Thread on it, and "Keep this book" keeps the one in use, whatever Chapter is started later. An open question stays open.

## Sub-features

- `taught-from-one-book` shows nothing while only one book teaches it.
- `taught-from-offered` says which book is in use, with a button beside each.
- `taught-from-chosen` has the other book in use. The question in the first Thread is still open.
- `taught-from-phone` is the same at phone width.

## How to get to it (user POV)

- Open a Concept that two books teach in the Concepts tab, and go down to "Taught from".

## Driving it with verify.mjs

Preconditions:

- One book is there, with a Chapter started. Run `$V open /new`, `$V choose "$($V pdf First book 10)"`, `$V wait "10 pages, 2 chapters"`, `$V click button "Start Rings"`, `$V wait "2 new concepts are on your map."` and `$V click tab "Concepts"`.

- **One book.** Run `$V click button "Idea on page 5"`, `$V wait "Taught in"` and `$V look`. Prints `Taught in` and `Rings`. Prints no `Taught from`.
- **Two books.** Run `$V click button "Work on this"`, `$V wait "Your next message in this thread begins it."`, `$V send "Ask me" "$($V turn other 'What is it?' 'What is the idea?')"`, `$V finished`, `$V wait "Just tell me"`, `$V click link "Add a source"`, `$V choose "$($V pdf Second book 10)"`, `$V wait "10 pages, 2 chapters"`, `$V click button "Start Groups"`, `$V wait "1 already on your map, 1 new."`, `$V wait "Until you choose, this is the book whose chapter you started last."`, `$V proof taught-from-offered` and `$V look`. Prints `Taught from`, `First`, `Second`, `in use`, `button "Use this book: First"` and `button "Keep this book: Second"`. The picture shows both books, the second in use, with a button beside each.
- **Chosen.** Run `$V click button "Use this book: First"`, `$V wait "You chose this."`, `$V proof taught-from-chosen` and `$V look`. Prints `First`, `in use`, `Second` and `button "Use this book: Second"`. Prints no `Use this book: First`. The picture shows the first book in use, without a button. Run `$V click link "Rings"`, `$V wait "Just tell me"` and `$V look`. Prints `What is it?` and `Just tell me`.
- **On a phone.** Run `$V resize 390 844`, `$V click button "Open the book and concepts"`, `$V wait "Taught from"`, `$V eval "document.querySelector('[aria-label^=\"Use this book\"]').scrollIntoView({ block: 'center' })"` and `$V proof taught-from-phone`. The picture shows both books and the button, and nothing wider than the screen. Run `$V resize 1400 900`, `$V open /` and `$V wait "First"`. `First` shows.
- **Saved.** Run `$V rows concepts`. Prints `"chosenSources"`.

## Gotchas

- The scripted model matches the first page of a later Chapter to the first Concept on the map, so the second book teaches "Idea on page 5".
- The page doesn't show which pages the tutor was sent. Tests cover that.
