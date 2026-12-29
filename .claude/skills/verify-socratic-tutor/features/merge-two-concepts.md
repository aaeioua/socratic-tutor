# Merge two Concepts

"Merge another concept into this one", on the screen where a Concept is edited, finds the other by some of its name. A step of its own then suggests which Parts of the two are the same, and shows the Parts, status and estimate that the Concept will have, which follow each choice. Nothing changes until "Merge" is pressed. After that the Concept has the answers, pages and links of both, the other is off the map, and Threads on it go on with the merged one. "Undo" brings both back.

## Sub-features

- `merge-step` shows the suggested pairs and the result.
- `merge-changed` shows the result for the Learner's own pairs.
- `merge-done` has one Concept with the Parts and answers of both, also above the Thread.
- `merge-undone` has both back as they were.
- `merge-loop` refuses a merge by which the Learner's own links go round in a circle, and shows the circle.
- `merge-phone` is the step at phone width.

## How to get to it (user POV)

- Open a Concept in the Concepts tab, or press its name above the Thread, press "Edit", and go down to "Merge".

## Driving it with verify.mjs

Preconditions:

- The sample is loaded and open. Run `$V compose exec -T app load-sample`, `$V open /`, `$V click link "Abstract Algebra (sample)"` and `$V wait "9 new concepts are on your map."`.

- **The step.** The Thread asks about the Concept that is going to be merged. Run `$V send "Ask me" "$($V turn other 'What is a coset?' 'What is the left coset $gH$?')"`, `$V finished`, `$V wait "Just tell me"`, `$V click tab "Concepts"`, `$V click button "Index of a subgroup"`, `$V click button "I know this"`, `$V wait "Mastered on your own word."`, `$V click button "Edit this concept"`, `$V fill "Merge another concept into this one" "left and right"`, `$V click button "Left and right cosets"`, `$V wait "These are suggestions, which you can change."`, `$V proof merge-step` and `$V look`. Prints `Learning`, `Estimate: 95%`, `On your word` and `Not asked yet`. The picture shows a list for each of the three Parts of the other, the first with a Part that it is the same as, and what the Concept will be.
- **Changed.** Run `$V pick "forming left and right cosets in additive notation" "Same as: why left"`, `$V proof merge-changed` and `$V look`. Prints `Learning`. The picture shows two pairs, and three Parts after the merge.
- **Nothing yet.** Run `$V click button "Cancel"`, `$V wait "Changes are saved as you make them"` and `$V look`. Prints `9 new concepts are on your map.`
- **Merged.** Run `$V fill "Merge another concept into this one" "left and right"`, `$V click button "Left and right cosets"`, `$V wait "These are suggestions, which you can change."`, `$V click button "Merge"`, `$V wait "Merged with “Left and right cosets”."`, `$V wait "8 new concepts are on your map."`, `$V proof merge-done` and `$V look`. Prints `Just tell me`. The picture shows the Thread with its question still open, the merged Concept above it with four bars, two of them green, and its four Parts in boxes.
- **An answer.** Run `$V send "A shifted subgroup." "$($V turn wrong 'Not so.' 'Which elements are in $gH$?')"`, `$V finished`, `$V wait "Missed:"`, `$V click button "Index of a subgroup"` and `$V look`. Prints `Learning` and `Asked, not passed`.
- **Undone.** Run `$V click button "Edit this concept"`, `$V click button "Undo"`, `$V wait "9 new concepts are on your map."`, `$V click button "Index of a subgroup"`, `$V proof merge-undone` and `$V look`. Prints `Asked, not passed` and `On your word`. The picture shows the Concept with its own two Parts, the first with the answer that was given after the merge.
- **A circle.** Run `$V click button "Edit this concept"`, `$V fill "Add a concept that it needs" "euler φ"`, `$V click button "Euler φ-function"`, `$V wait "Now needs “Euler φ-function”."`, `$V click button "Index of a subgroup"`, `$V click button "Euler φ-function"`, `$V click button "Edit this concept"`, `$V fill "Add a concept that it needs" "left and right"`, `$V click button "Left and right cosets"`, `$V wait "Now needs “Left and right cosets”."`, `$V click button "Euler φ-function"`, `$V click button "All concepts"`, `$V click button "Index of a subgroup"`, `$V click button "Edit this concept"`, `$V fill "Merge another concept into this one" "left and right"`, `$V click button "Left and right cosets"`, `$V wait "These are suggestions, which you can change."`, `$V click button "Merge"`, `$V wait "Not merged, because your own links would go round in a circle:"`, `$V proof merge-loop` and `$V click button "Cancel"`. The picture shows the circle by the names of its Concepts, above both buttons.
- **On a phone.** The panel closes when the window gets narrow. Run `$V resize 390 844`, `$V click button "Open the book and concepts"`, `$V click tab "Concepts"`, `$V fill "Merge another concept into this one" "partition"`, `$V click button "Cosets partition the group"`, `$V wait "These are suggestions, which you can change."` and `$V proof merge-phone`. The picture shows the step with both buttons in reach, and nothing wider than the screen. Run `$V click button "Cancel"`, `$V resize 1400 900`, `$V open /` and `$V wait "Abstract Algebra (sample)"`. `Abstract Algebra (sample)` shows.
- **Saved.** Run `$V rows log`. Prints `"does": "merge"`. Prints `"does": "unmerge"`.

## Gotchas

- The scripted model always takes the first Parts of the two for the same, whatever they say.
- Undo is for the latest edit, so what was edited on the merged Concept since is undone first.
