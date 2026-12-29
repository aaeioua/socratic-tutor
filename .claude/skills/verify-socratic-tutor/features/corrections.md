# Corrections

The Learner has the last word on what they know. In a Concept's details, "I know this" makes it mastered, shown as their own word, and "I don't know this" starts it again from nothing. What they said and when stays in the details, and so do the earlier answers. A Thread on the Concept goes by it from the next message.

## Sub-features

- `corrections-known` masters a Concept on the Learner's word.
- `corrections-missed` returns it to learning after a later miss.
- `corrections-unknown` starts it again, with the earlier answers still there.

## How to get to it (user POV)

- Open a Concept in the Concepts tab, or press its name above the Thread, and press one of the two buttons.

## Driving it with verify.mjs

Preconditions:

- The sample is loaded and open. Run `$V compose exec -T app load-sample`, `$V open /`, `$V click link "Abstract Algebra (sample)"` and `$V wait "9 new concepts are on your map."`.

- **Not started.** Run `$V click button "Left and right cosets 0 of 3 parts passed"`, `$V wait "Not asked yet"` and `$V look`. Prints `button "I know this"`. Prints no `button "I don't know this"`.
- **I know this.** Run `$V send "Hi" "$($V turn other 'What is a coset?' 'What is the left coset $gH$?')"`, `$V finished`, `$V wait "Just tell me"`, `$V click button "I know this"`, `$V wait "Mastered on your own word."`, `$V click text "How this is worked out"`, `$V proof corrections-known` and `$V look`. Prints `You said “I know this”`, `On your word`, `Estimate: 95%, from 0 counted answers since you said "I know this".` and `button "I don't know this"`. Prints no `button "I know this"` and `It starts at`. The picture shows three green bars above the Thread, the Concept as mastered on the Learner's own word, and each Part as on their word.
- **A later miss.** Run `$V send "Test me" "$($V turn other 'Is this one?' 'Is every coset a subgroup?')"`, `$V finished`, `$V send "Yes." "$($V turn wrong 'Not so.')"`, `$V finished`, `$V gone "Mastered on your own word."`, `$V proof corrections-missed` and `$V look`. Prints `Learning`, `Asked, not passed`, `On your word`, `button "I know this"` and `button "I don't know this"`. The picture shows one amber bar and two green ones.
- **I don't know this.** Run `$V click button "I don't know this"`, `$V wait "Not asked again yet"`, `$V click text "Not asked again yet"`, `$V wait "Is every coset a subgroup?"`, `$V proof corrections-unknown` and `$V look`. Prints `Not started`, `You said “I know this”`, `You said “I don't know this”`, `Not asked again yet` and `Yes.`. The picture shows three grey bars, and the earlier answer under the first Part.
- **Saved.** Run `$V rows log`. Prints `"says": "i_know_this"`. Prints `"says": "i_dont_know_this"`.

## Gotchas

- A question that was open stays open, and an answer to it counts. A tutor who leads doesn't come back to it if the Learner said that they know it.
- With Parts on the Learner's word, the name of the button above the Thread counts them apart: `Left and right cosets 0 of 3 parts passed, 3 on your word`.
