# The Concept Map, drawn

On a computer, the Concepts tab shows the Concepts as a list or as a map, and the browser remembers which. On the map they stand under their Chapters, each below what it needs there, with its status and the mark "Due". Lines lead from each Prerequisite to what needs it. Pressing a Concept selects it: what it needs is marked "Needed first", what it leads to "Leads here", and its lines to other Chapters show. "Details" under it opens its details, and "All concepts" goes back to the same place.

## Sub-features

- `concept-map-drawn` draws the Concepts of each Chapter, marks the one being taught, and offers to start the other Chapters.
- `concept-map-selected` marks what the selected Concept needs and leads to, also in other Chapters.
- `concept-map-details` opens a Concept's details and comes back to the same place.
- `concept-map-follows` shows a new status, a Concept that is Due and a changed link.
- `concept-map-dark` is the map in the dark theme.
- `concept-map-phone` has only the list.

## How to get to it (user POV)

- Choose the Concepts tab, and then "Map".

## Driving it with verify.mjs

Preconditions:

- The sample is loaded and open. Run `$V compose exec -T app load-sample`, `$V open /`, `$V click link "Abstract Algebra (sample)"` and `$V wait "9 new concepts are on your map."`.

- **Drawn.** Run `$V click tab "Concepts"`, `$V click radio "Map"`, `$V wait "Being taught"`, `$V proof concept-map-drawn` and `$V look`. Prints `Being taught`, `Third Isomorphism Theorem` and `radio "Map" checked`. The picture shows the first Chapter's Concepts in rows, with a line from each to what needs it, and "Being taught" on the first.
- **Selected.** Run `$V click text "Index of a subgroup"`, `$V wait "Leads here"`, `$V proof concept-map-selected` and `$V look`. Prints `Needed first`, `Leads here` and `button "Details of Index of a subgroup"`. The picture shows one Concept marked "Needed first" and one "Leads here", with blue lines, and another blue line that goes down to Chapter 10.
- **To an earlier Chapter.** Run `$V click text "Third Isomorphism Theorem"`, `$V wait "Needed first"`, `$V proof concept-map-earlier` and `$V look`. Prints `Factor (quotient) groups`, `Needed first` and `Third Isomorphism Theorem`. Prints no `Leads here`. The picture shows a blue line from "Factor (quotient) groups" in Chapter 10 down to "Third Isomorphism Theorem" in Chapter 11.
- **To a later Chapter.** Run `$V click text "Index of a subgroup"`, `$V click button "Details of Index of a subgroup"`, `$V click button "Edit this concept"`, `$V fill "Add a concept that it needs" "kernel"`, `$V click button "Kernel of a homomorphism"`, `$V wait "Now needs “Kernel of a homomorphism”."`, `$V click button "Index of a subgroup"`, `$V click button "All concepts"`, `$V wait "Leads here"` and `$V proof concept-map-between`. The picture shows a blue line that comes up from a later Chapter to under "Index of a subgroup".
- **Follows.** Run `$V click button "Details of Index of a subgroup"`, `$V click button "I know this"`, `$V click button "All concepts"`, `$V later 90`, `$V wait "Due" 15`, `$V proof concept-map-due` and `$V look`. Prints `Mastered` and `Due`. The picture shows the mark beside "Mastered" on the selected Concept.
- **Dark.** Run `$V click radio "Dark"`, `$V proof concept-map-dark` and `$V click radio "Auto"`. The picture shows the lines and marks clearly on the dark page.
- **Remembered.** Run `$V open /`, `$V click link "Abstract Algebra (sample)"`, `$V click tab "Concepts"` and `$V wait "Being taught"`. `Being taught` shows.
- **On a phone.** The panel is closed at first. Run `$V resize 390 844`, `$V click button "Open the book and concepts"`, `$V wait "Third Isomorphism Theorem"`, `$V proof concept-map-phone` and `$V look`. Prints `button "Left and right cosets"`. Prints no `Being taught` and `radio "Map"`. The picture shows the list. Run `$V resize 1400 900` and `$V wait "Being taught"`. The map is back.
- **Chapters to start.** Run `$V open /new`, `$V choose "$($V pdf Mapped book 10)"`, `$V wait "10 pages, 2 chapters"`, `$V click button "Start Rings"`, `$V wait "2 new concepts are on your map."`, `$V click tab "Concepts"`, `$V wait "Idea on page 6"`, `$V proof concept-map-start` and `$V look`. Prints `button "Start Groups"`, `Idea on page 5` and `Idea on page 6`. The picture shows Groups with "Start" and nothing under it.
- **Back to the list.** Run `$V click radio "List"` and `$V look`. Prints `button "Idea on page 5"`.

## Gotchas

- The browser remembers the map, so this file ends with the list, which the other files need.
- A line that others imply is left out. The details still name that Prerequisite.
