# Change what a Concept needs

Under "Needs" on the screen where a Concept is edited, the Learner finds another Concept by typing some of its name and adds it, or removes what is there, also an idea from a Chapter not yet started. Their links win: if one closes a loop, the app drops its own newest link in it and says which. If the loop is all their own, the link is refused and the loop is shown. Each change can be undone as other edits can.

## Sub-features

- `needs-added` finds a Concept by its name and adds it to what this one needs. If that closes a loop, the app drops its own newest link in it and says which.
- `needs-loop` refuses a link that would close a loop of the Learner's own, and shows the loop.
- `needs-idea` removes an idea from a Chapter not yet started, which that Chapter doesn't add again.
- `needs-many` finds one of 130 Concepts on a phone.

## How to get to it (user POV)

- Open a Concept in the Concepts tab, press "Edit", and go down to "Needs".

## Driving it with verify.mjs

Preconditions:

- The sample is loaded and open. Run `$V compose exec -T app load-sample`, `$V open /`, `$V click link "Abstract Algebra (sample)"` and `$V wait "9 new concepts are on your map."`.

- **Needs another.** Run `$V click tab "Concepts"`, `$V click button "Left and right cosets"`, `$V click button "Edit this concept"`, `$V fill "Add a concept that it needs" "SUBGROUP index"`, `$V click button "Index of a subgroup"`, `$V wait "Now needs “Index of a subgroup”."`, `$V wait "the app dropped its own link: “Index of a subgroup” no longer needs “Left and right cosets”."` and `$V proof needs-added`. The picture shows the new Prerequisite under Needs with a button to remove it, the dropped link below, and the empty search box.
- **A loop refused.** Run `$V click button "Left and right cosets"`, `$V click button "Index of a subgroup"`, `$V click button "Edit this concept"`, `$V fill "Add a concept that it needs" "right cosets"`, `$V click button "Left and right cosets"`, `$V wait "“Index of a subgroup” needs “Left and right cosets”, which needs “Index of a subgroup”."` and `$V proof needs-loop`. The picture shows the loop in red under the search box, and nothing under Needs.
- **The link undone.** Run `$V click button "Index of a subgroup"`, `$V click button "All concepts"`, `$V click button "Left and right cosets"`, `$V click button "Edit this concept"`, `$V click button "Undo"`, `$V gone "Now needs"`, `$V click button "Left and right cosets"` and `$V look`. Prints `Needs`, `Nothing on your map.`, `Leads to` and `Index of a subgroup`.
- **An idea removed.** Run `$V open /new`, `$V choose "$($V pdf Ideas book 10)"`, `$V wait "10 pages, 2 chapters"`, `$V click button "Start Rings"`, `$V wait "2 new concepts are on your map."`, `$V click button "See them"`, `$V click button "Idea on page 5"`, `$V click button "Edit this concept"`, `$V click button "Remove The first idea"`, `$V wait "No longer needs “The first idea”."` and `$V proof needs-idea`. The picture shows nothing under Needs, and Undo. Run `$V click button "Idea on page 5"`, `$V click button "Rings"`, `$V click button "All concepts"`, `$V click button "Start Groups"`, `$V wait "1 already on your map, 1 new."`, `$V click button "See them"`, `$V click button "Idea on page 5"` and `$V look`. Prints `Needs`, `Nothing on your map.` and `Leads to`.
- **One of many.** Run `$V open /new`, `$V choose "$($V pdf Many book 655)"`, `$V wait "655 pages, 2 chapters" 60`, `$V click button "Start Rings"`, `$V wait "130 new concepts are on your map." 60`, `$V resize 390 844`, `$V click tab "Concepts"`, `$V click button "Idea on page 263"`, `$V click button "Edit this concept"`, `$V fill "Add a concept that it needs" "idea 3"`, `$V wait "Idea on page 300"` and `$V proof needs-many`. The picture shows the found Concepts in a list of its own that scrolls, with nothing cut off at the side. Run `$V fill "Add a concept that it needs" "392"`, `$V click button "Idea on page 392"`, `$V wait "Now needs “Idea on page 392”."`, `$V wait "“Idea on page 392” no longer needs “Idea on page 391”."`, `$V resize 1400 900`, `$V open /` and `$V wait "Abstract Algebra (sample)"`. `Abstract Algebra (sample)` shows.
- **Saved.** Run `$V rows log`. Prints `"does": "link"`. Run `$V rows links`. Prints `"gone": "dropped"`.

## Gotchas

- A dropped link comes back by itself once nothing closes a loop with it any more.
- The scripted model has each Concept need the one of the page before, and the first one need "The first idea" from Groups.
