# Delete a Concept

"Delete this Concept", at the end of the screen where a Concept is edited, takes it off the map after a confirmation that says how many answers go out of sight. What needed it then needs what it needed, and a Thread on it goes on without a Concept. It stays deleted, also when another Chapter teaches it. The deleted Concepts are folded away at the end of the Concepts tab, each with "Bring back", which returns it with its Parts, answers, status and links.

## Sub-features

- `delete-asked` asks first, and says how many answers go out of sight.
- `delete-done` takes it off the list and out of its Thread, whose old messages and result lines stay.
- `delete-listed` lists the deleted Concepts at the end of the Concepts tab.
- `delete-back` brings one back as it was.
- `delete-chapter` says in a Chapter's Thread that all it teaches has been deleted.
- `delete-phone` is the confirmation at phone width.

## How to get to it (user POV)

- Open a Concept in the Concepts tab, or press its name above the Thread, press "Edit", and go down to "Delete this Concept".
- To bring one back, choose "All Concepts" in the Concepts tab, and open the line at the end.

## Driving it with verify.mjs

Preconditions:

- The sample is loaded and open. Run `$V compose exec -T app load-sample`, `$V open /`, `$V click link "Abstract Algebra (sample)"` and `$V wait "9 new Concepts are on your map."`.

- **Asked first.** Run `$V send "Ask me" "$($V turn other 'What is a coset?' 'What is the left coset $gH$?')"`, `$V finished`, `$V send "A subgroup." "$($V turn wrong 'Not so. What is in it?' 'Which elements are in $gH$?')"`, `$V finished`, `$V wait "Just tell me"`, `$V click button "Left and right cosets 0 of 3 Parts passed"`, `$V click button "Edit this Concept"`, `$V click button "Delete this Concept"`, `$V wait "1 answer goes out of sight with it."` and `$V proof delete-asked`. The picture shows the question with the name of the Concept, what happens to its answer and links, and that it can be brought back.
- **Deleted.** Run `$V click button "Delete Concept"`, `$V wait "8 new Concepts are on your map."`, `$V gone "Just tell me"`, `$V wait "1 deleted Concept"`, `$V proof delete-done` and `$V look`. Prints `Missed: forming left and right cosets in multiplicative notation`. The picture shows the Thread with its messages and the line of the answer, no Concept above it, and the list without the Concept.
- **Listed.** Run `$V click text "1 deleted Concept"`, `$V wait "Bring back"`, `$V proof delete-listed` and `$V look`. Prints `button "Bring back Left and right cosets"`. The picture shows the deleted Concept at the end of the list, with its button.
- **The Thread goes on.** Run `$V send "And now?" '["We go on."]'`, `$V reply "We go on."` and `$V look`. Prints `Missed: forming left and right cosets in multiplicative notation` and `We go on.`
- **Brought back.** Run `$V click button "Bring back Left and right cosets"`, `$V gone "1 deleted Concept"`, `$V wait "9 new Concepts are on your map."`, `$V click button "Left and right cosets"`, `$V proof delete-back` and `$V look`. Prints `Learning`, `Asked, not passed`, `Leads to` and `Cosets partition the group`. The picture shows the Concept with its Parts and what it leads to.
- **A Chapter without any.** Run `$V open /new`, `$V choose "$($V pdf Gone book 10)"`, `$V wait "10 pages, 2 Chapters"`, `$V click button "Start Rings"`, `$V wait "2 new Concepts are on your map."`, `$V click button "See them"`, `for n in 5 6; do $V click button "Idea on page $n" && $V click button "Edit this Concept" && $V click button "Delete this Concept" && $V click button "Delete Concept" && $V gone "Delete Concept" || exit 1; done`, `$V wait "You have deleted every Concept that this Chapter teaches."` and `$V proof delete-chapter`. The picture shows that sentence in the Thread, and a button to all Concepts.
- **Stays deleted.** Run `$V click button "All Concepts"`, `$V click button "Start Groups"`, `$V wait "1 new Concept is on your map."`, `$V click tab "Concepts"` and `$V wait "2 deleted Concepts"`. `2 deleted Concepts` shows.
- **On a phone.** The panel closes when the window gets narrow. Run `$V resize 390 844`, `$V click button "Open the book and Concepts"`, `$V click tab "Concepts"`, `$V click button "Idea on page 4"`, `$V click button "Edit this Concept"`, `$V click button "Delete this Concept"`, `$V wait "You haven't answered anything on it yet."` and `$V proof delete-phone`. The picture shows the question at the bottom of the screen, with both buttons in reach. Run `$V click button "Cancel"`, `$V resize 1400 900`, `$V open /` and `$V wait "Abstract Algebra (sample)"`. `Abstract Algebra (sample)` shows.
- **Saved.** Run `$V rows log`. Prints `"does": "delete"`. Prints `"does": "bring_back"`. Run `$V rows concepts`. Prints `"deleted": true`.

## Gotchas

- A Concept that is brought back before the next message in its Thread is taught there as before, with its question still open.
- A link is left out when the Concept is back if it would close a loop by now. The screen where the Concept is edited says which, until the next edit.
