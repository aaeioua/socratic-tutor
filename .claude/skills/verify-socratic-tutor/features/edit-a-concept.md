# Edit a Concept

"Edit" in a Concept's details opens a screen in the right panel, beside the Thread, where the Learner renames the Concept and adds, rewords or removes its Parts. What it needs is in [Change what a Concept needs](change-what-a-concept-needs.md). Each change is saved as it is made, holds for the tutor from the next message, and can be undone, the latest first, also days later. Answers are kept: those on a removed Part stay readable under "Removed parts".

## Sub-features

- `edit-name` renames the Concept everywhere at once.
- `edit-added` adds a Part, which takes a mastered Concept back to learning.
- `edit-removed` removes a Part, drops the question that was open on it, and keeps its answers.
- `edit-refused` refuses an empty name or Part, and removing the last Part.
- `edit-undone` undoes the edits one at a time.
- `edit-phone` is the same screen at phone width.

## How to get to it (user POV)

- Open a Concept in the Concepts tab, or press its name above the Thread, and press "Edit".

## Driving it with verify.mjs

Preconditions:

- The sample is loaded and open. Run `$V compose exec -T app load-sample`, `$V open /`, `$V click link "Abstract Algebra (sample)"` and `$V wait "9 new concepts are on your map."`.

- **Renamed.** Run `$V click button "Left and right cosets 0 of 3 parts passed"`, `$V click button "I know this"`, `$V wait "Mastered on your own word."`, `$V click button "Edit this concept"`, `$V fill "Name" "Shifted subgroups"`, `$V press Enter`, `$V wait "Renamed. It was “Left and right cosets”."` and `$V proof edit-name`. The picture shows the new name in the box and above the Thread, three Parts in boxes, and Undo at the bottom.
- **A Part added.** Run `$V fill "New part" "how many cosets there are"`, `$V click button "Add"`, `$V wait "Part added: “how many cosets there are”."`, `$V click button "Shifted subgroups"`, `$V wait "Learning"`, `$V proof edit-added` and `$V look`. Prints `Shifted subgroups`, `On your word` and `Not asked yet`. The picture shows three green bars and a grey one, and the Concept as learning.
- **A Part removed.** Run `$V send "Ask me" "$($V turn other 'What is a coset?' 'What is the left coset $gH$?')"`, `$V finished`, `$V send "A subgroup." "$($V turn wrong 'Not so. What is in it?' 'Which elements are in $gH$?')"`, `$V finished`, `$V wait "Just tell me"`, `$V click button "Edit this concept"`, `$V click button "Remove part 1"`, `$V wait "Part removed:"`, `$V gone "Just tell me"`, `$V click button "Shifted subgroups"`, `$V wait "Removed parts"`, `$V proof edit-removed` and `$V look`. Prints `Missed: forming left and right cosets in multiplicative notation` and `Removed parts`. The picture shows the line of the answer still in the Thread, and the Part under Removed Parts.
- **Refused.** Run `$V click button "Edit this concept"`, `$V fill "Name" ""`, `$V press Enter`, `$V wait "A concept needs a name."`, `$V press Escape`, `$V gone "A concept needs a name."`, `$V fill "New part" " "`, `$V click button "Add"` and `$V wait "A part can't be empty."`. `A part can't be empty.` shows.
- **Undone.** Run `$V open /`, `$V click link "Abstract Algebra (sample)"`, `$V click tab "Concepts"`, `$V click button "Shifted subgroups"`, `$V click button "Edit this concept"`, `$V click button "Undo"`, `$V wait "Part added:"`, `$V click button "Undo"`, `$V wait "Renamed."`, `$V click button "Undo"`, `$V gone "Renamed."`, `$V click button "Left and right cosets"`, `$V proof edit-undone` and `$V look`. Prints `Left and right cosets`, `Learning`, `Asked, not passed` and `On your word`. The picture shows the three Parts as they were, the first with its answer.
- **On a phone.** The panel closes when the window gets narrow. Run `$V resize 390 844`, `$V click button "Left and right cosets 0 of 3 parts passed, 2 on your word"`, `$V click button "Edit this concept"`, `$V wait "Changes are saved"` and `$V proof edit-phone`. The picture shows each Part in a box that is as high as its text, with nothing cut off. Run `$V resize 1400 900`, `$V open /` and `$V wait "Abstract Algebra (sample)"`. `Abstract Algebra (sample)` shows.
- **Saved.** Run `$V rows log`. Prints `"type": "undo"`. Prints `"does": "remove"`.

## Gotchas

- A box is saved when it is left or Enter is pressed in it. Escape puts back what was saved last. A new Part is only added by "Add" or Enter.
- A question that was open on a removed Part comes back if the removal is undone before the next message.
