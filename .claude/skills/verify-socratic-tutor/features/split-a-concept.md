# Split a Concept

"Split this concept", on the screen where a Concept is edited, is for one that holds two ideas. A step of its own asks which Parts move and what the new Concept is called, and shows the Parts, status and estimate that both will have. Nothing changes until "Split" is pressed. After that the answers are with their Parts, both start from the estimate that there was, and a Thread with an open question goes on with the Concept that has its Part. "Undo" makes one of them again.

## Sub-features

- `split-step` shows what both Concepts will be.
- `split-done` has two Concepts, with the Thread on the one that has the open question.
- `split-refused` keeps the split while the new Concept has edits of its own.
- `split-undone` has one Concept with the answers that were given since.
- `split-phone` is the step at phone width.

## How to get to it (user POV)

- Open a Concept with two or more Parts in the Concepts tab, or press its name above the Thread, press "Edit", and go down to "Split".

## Driving it with verify.mjs

Preconditions:

- The sample is loaded and open. Run `$V compose exec -T app load-sample`, `$V open /`, `$V click link "Abstract Algebra (sample)"` and `$V wait "9 new concepts are on your map."`.

- **The step.** Its third Part is asked about. Run `$V send "Ask me" "$($V turn other 'Why may they differ?' 'Why may gH and Hg differ?' 3)"`, `$V finished`, `$V wait "Just tell me"`, `$V click tab "Concepts"`, `$V click button "Left and right cosets"`, `$V click button "I know this"`, `$V wait "Mastered on your own word."`, `$V click button "Edit this concept"`, `$V click button "Split this concept"`, `$V wait "Choose at least one part to move, and leave at least one."`, `$V click checkbox "why left and right cosets may differ"`, `$V fill "Name of the new concept" "Why cosets differ"`, `$V wait "Estimate: 95%"`, `$V proof split-step` and `$V look`. Prints `Mastered`, `Estimate: 95%`, `Mastered` and `Estimate: 95%`. The picture shows three Parts with a box each, the last one ticked, and below them both Concepts with their Parts.
- **Nothing yet.** Run `$V click button "Cancel"`, `$V wait "Changes are saved as you make them"` and `$V look`. Prints `9 new concepts are on your map.`
- **Split.** Run `$V click button "Split this concept"`, `$V click checkbox "why left and right cosets may differ"`, `$V fill "Name of the new concept" "Why cosets differ"`, `$V click button "Split"`, `$V wait "Split. The other parts went to “Why cosets differ”."`, `$V wait "10 new concepts are on your map."`, `$V proof split-done` and `$V look`. Prints `Why cosets differ` and `Just tell me`. The picture shows the Thread with its question still open, the new Concept above it with one bar, and the two Parts that stayed in boxes.
- **An answer.** Run `$V send "No idea." "$($V turn wrong 'Think of S3.' 'Is it abelian?')"`, `$V finished`, `$V wait "Missed:"`, `$V click button "Left and right cosets"`, `$V click button "All concepts"` and `$V look`. Prints `Left and right cosets`, `Mastered`, `Why cosets differ` and `Learning`.
- **Not yet undone.** Run `$V click button "Why cosets differ"`, `$V click button "Edit this concept"`, `$V fill "Name" "Cosets that differ"`, `$V press Enter`, `$V wait "Renamed. It was “Why cosets differ”."`, `$V click button "Cosets that differ"`, `$V click button "All concepts"`, `$V click button "Left and right cosets"`, `$V click button "Edit this concept"`, `$V click button "Undo"`, `$V wait "The split can't be undone yet, because “Cosets that differ” has been edited since. Undo that first."` and `$V proof split-refused`. The picture shows why beside "Undo".
- **Undone.** Run `$V click button "Left and right cosets"`, `$V click button "All concepts"`, `$V click button "Cosets that differ"`, `$V click button "Edit this concept"`, `$V click button "Undo"`, `$V wait "Why cosets differ"`, `$V click button "Why cosets differ"`, `$V click button "All concepts"`, `$V click button "Left and right cosets"`, `$V click button "Edit this concept"`, `$V click button "Undo"`, `$V wait "9 new concepts are on your map."`, `$V click button "Left and right cosets"`, `$V proof split-undone` and `$V look`. Prints `Learning`, `On your word`, `On your word` and `Asked, not passed`. The picture shows one Concept with its three Parts, the last with the answer that was given after the split.
- **On a phone.** The panel closes when the window gets narrow. Run `$V click button "Edit this concept"`, `$V resize 390 844`, `$V click button "Open the book and concepts"`, `$V click tab "Concepts"`, `$V click button "Split this concept"`, `$V click checkbox "why left and right cosets may differ"`, `$V wait "Parts that move"` and `$V proof split-phone`. The picture shows the step with both buttons in reach, and nothing wider than the screen. Run `$V click button "Cancel"`, `$V resize 1400 900`, `$V open /` and `$V wait "Abstract Algebra (sample)"`. `Abstract Algebra (sample)` shows.
- **Saved.** Run `$V rows log`. Prints `"does": "split"`. Prints `"does": "unsplit"`.

## Gotchas

- "Split" can't be pressed without a name.
- Undo is on the Concept that kept its name. What was edited on the new one since is undone there first.
