# Mastery

After each answer that gives a result, a small line under it says whether it passed, missed or wasn't counted, and on which Part. Above the Thread, the current Concept has a bar for each Part. The Concepts tab says of each Concept whether it is not started, learning or mastered. Its details show the answers behind each Part, and fold the estimate away under "How this is worked out".

## Sub-features

- `mastery-line` shows the result under the answer, and opens the Concept.
- `mastery-bars` shows the Parts of the current Concept above the Thread, and opens it.
- `mastery-status` shows each Concept's status in the list.
- `mastery-answers` shows the questions and answers behind a Part, with why one wasn't counted.
- `mastery-estimate` explains the estimate when it is unfolded.
- `mastery-lost` returns a Concept to learning after a miss.

## How to get to it (user POV)

- Answer the tutor's question in a Thread on a Concept, and press the line under the answer.
- Press the Concept's name above the Thread.
- Choose the Concepts tab, and then a Concept.

## Driving it with verify.mjs

Preconditions:

- The sample is loaded and open. Run `$V compose exec -T app load-sample`, `$V open /`, `$V click link "Abstract Algebra (sample)"` and `$V wait "9 new concepts are on your map."`.

- **Not started.** Run `$V click button "Left and right cosets 0 of 3 parts passed"`, `$V wait "Not asked yet"` and `$V look`. Prints `Not started`, `Not asked yet` and `How this is worked out`. Prints no `Estimate:`.
- **Miss.** Run `$V send "Hi" "$($V turn other 'What is a coset?' 'What is the left coset $gH$?')"`, `$V finished`, `$V send "A subgroup." "$($V turn wrong 'Not so. What is in it?' 'Which elements are in $gH$?')"`, `$V finished`, `$V wait "Missed: forming left and right cosets in multiplicative notation"` and `$V proof mastery-miss`. The picture shows the line between the answer and the reply, one amber bar of three above the Thread, and the Concept as learning.
- **Not counted.** Run `$V send "All the gh." "$($V turn right 'Right. And in S3?' 'What is $(12)H$ in $S_3$?')"`, `$V finished`, `$V send "Just tell me" "$($V turn wants_answer 'It is this.')"`, `$V finished` and `$V wait "Not counted: forming left"`. `Not counted: forming left` shows.
- **The answers.** Run `$V click text "Shown, not passed"`, `$V wait "Not counted, because you asked to be told."`, `$V click text "How this is worked out"`, `$V wait "Estimate:"`, `$V proof mastery-answers` and `$V look`. Prints `A subgroup.`, `Not counted, because you asked to be told.`, `Estimate: 13%, from 1 counted answer.`, `It starts at 20%.` and `a lucky guess (20%), for a slip although you understand it (10%), and for learning something from each counted answer (10%).`. The picture shows the questions with their formulas typeset, each with its answer, its result and its date.
- **Passed.** Run `$V send "More" "$($V turn other 'What about sums?' 'What is $g+H$?' 2)"`, `$V finished`, `$V send "All g+h, by the same rule." "$($V turn right 'Right. Can they differ?' 'Can $gH$ and $Hg$ differ?' 3)"`, `$V finished`, `$V wait "Passed: forming left and right cosets in additive notation"`, `$V send "Yes, in S3." "$($V turn right 'Right. Again?' 'What is $1+2Z$?' 2)"`, `$V finished`, `$V click button "Left and right cosets 2 of 3 parts passed"` and `$V look`. Prints `button "All concepts"`.
- **Mastered.** The first Part still has to be passed. Run `$V send "The odd numbers." "$($V turn right 'Right. And this?' 'What is $eH$?')"`, `$V finished`, `$V click button "Left and right cosets 2 of 3 parts passed"` and `$V look`. Prints `button "All concepts"`. Run `$V send "H itself, as eh = h." "$($V turn right 'Right.')"`, `$V finished`, `$V click button "Left and right cosets 3 of 3 parts passed"`, `$V wait "Mastered"` and `$V proof mastery-mastered`. The picture shows three green bars and the Concept as mastered.
- **The list.** Run `$V click button "All concepts"`, `$V proof mastery-list` and `$V look`. Prints `Left and right cosets`, `Mastered`, `Cosets partition the group` and `Not started`.
- **Opened from the line.** Run `$V click text "Missed:"`, `$V wait "How this is worked out"` and `$V look`. Prints `button "All concepts"`.
- **Lost.** Run `$V send "Ask me more" "$($V turn other 'Is this one?' 'Is every coset a subgroup?')"`, `$V finished`, `$V send "Yes." "$($V turn wrong 'Not so.' 'Which one is?')"`, `$V finished`, `$V click button "Left and right cosets 2 of 3 parts passed"` and `$V wait "Learning"`. `Learning` shows.
- **Saved.** Run `$V rows concepts`. Prints `"name": "Left and right cosets"`. Run `$V rows log`. Prints `"outcome": "not_counted"`.

## Gotchas

- A question gives one result. After a miss, the answers to the smaller questions that follow show no line.
- The bars are named by how many Parts are passed, so the button's name changes with each pass. `look` prints only the Concept's name, so click the button by its whole name to check them.
