# Add from a Thread

When the Learner asks about something that isn't on their map, a line under the tutor's answer offers to add it. If a Chapter that they haven't started covers it, the line offers to start that. Nothing is added without a yes, and after "No" the same isn't offered again in that Thread. What was added stands under "From your Threads" in the Concepts tab.

## Sub-features

- `aside-offer` offers to add an idea, in one line with two buttons.
- `aside-added` says that it was added, with "Work on this" and Undo, and the Thread stays on its Concept.
- `aside-undo` takes it off the map again.
- `aside-no` takes the offer away, and doesn't make it again in that Thread.
- `aside-failed` keeps the offer, with the reason, when no model answers.
- `aside-chapter` offers to start the Chapter that covers it.

## How to get to it (user POV)

- In any Thread but a Review, ask about something that no Concept on the map covers.

## Driving it with verify.mjs

Preconditions:

- A Chapter's Concepts have been found, and its Thread is on the first. Run `$V open /new`, `$V choose "$($V pdf Algebra book 10)"`, `$V wait "10 pages, 2 Chapters"`, `$V click button "Start Groups"`, `$V wait "You could begin with"`, `$V click button "Begin Idea on page 3"`, `$V reply "Go on."` and `$V finished`.

- **Offer.** Run `$V send "What is a lattice?" "$($V aside 'An ordered set with joins.' Lattices)"`, `$V reply "An ordered set with joins."`, `$V finished`, `$V wait "Lattices isn't on your map."`, `$V proof aside-offer` and `$V look`. Prints `button "Add Lattices to your map"` and `button "No, leave out Lattices"`. The picture shows one line under the reply, with "Add it" and "No". Run `$V rows concepts`. Prints no `"name": "Lattices"`.
- **Added.** Run `$V click button "Add Lattices to your map"`, `$V wait "Adding Lattices to your map"`, `$V wait "Lattices was added to your map."`, `$V proof aside-added` and `$V look`. Prints `button "Idea on page 3"`, `button "Work on this"` and `button "Undo adding Lattices"`. The picture shows the line, and the Thread still on page 3.
- **In the Concepts tab.** Run `$V click tab "Concepts"`, `$V wait "From your Threads"`, and `$V proof aside-concepts`. The picture shows it under a heading of its own. Run `$V click button "Lattices"`, `$V wait "You had this added in a Thread"`, `$V proof aside-details` and `$V look`. Prints `Can explain Lattices.`, `Needs` and `Idea on page 3`.
- **Undo.** Run `$V click button "Undo adding Lattices"`, `$V gone "Lattices was added to your map."` and `$V rows concepts`. Prints no `"name": "Lattices"`.
- **No.** Run `$V send "And a ring?" "$($V aside 'It has two operations.' Modules)"`, `$V finished`, `$V click button "No, leave out Modules"`, `$V gone "Modules isn't on your map."`, `$V send "A module, I mean." "$($V aside 'Like a vector space.' modules)"`, `$V reply "Like a vector space."`, `$V finished` and `$V look`. Prints no `button "Add modules to your map"`.
- **Failed.** Run `$V send "Busy beavers?" "$($V aside 'They halt late.' 'The busy beaver')"`, `$V finished`, `$V click button "Add The busy beaver to your map"`, `$V wait "The busy beaver couldn't be added to your map."` and `$V proof aside-failed`. The picture shows the reason, with "Try again" and "No". Run `$V click button "Add The busy beaver to your map"` and `$V wait "The busy beaver was added to your map."`. It is added.
- **A Chapter.** Run `$V send "What is a ring?" "$($V aside 'It has two operations.' 'The ideal' Rings)"`, `$V finished`, `$V wait "The ideal is in the Chapter Rings, which you haven't started."`, and `$V proof aside-chapter`. The picture shows the line with "Start it" and "No". Run `$V click button "Start Rings"`, `$V wait "Finding this Chapter's Concepts"` and `$V proof aside-started`. The picture shows the Thread on Rings.
- **In a narrow window.** Run `$V click link "Groups"`, `$V wait "which you have started."`, `$V click button "Close the panel"`, `$V resize 390 800`, `$V proof aside-narrow`, `$V resize 1400 900` and `$V wait "New Thread"`. The picture shows the line with its button below it or beside it, with nothing cut off.

## Gotchas

- The script names the idea, so this doesn't show when the real tutor makes an offer: `npm run cases` does.
- In the script, the words of a reply are on the page before the tutor writes them. The offer's line isn't in it.
