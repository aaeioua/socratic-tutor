# Lookups

When the pages of the current Concept aren't enough, the tutor looks in the Learner's own book before it replies. Meanwhile the Thread says so. What it then says about the book carries the number of a page, checked by the app, and nothing else of how it was found. When the Learner asks for another Concept, the Thread goes on to that one.

The Threads of the sample Project start on a Concept. How any other Thread gets to one is in [Through a Chapter](through-a-chapter.md).

## Sub-features

- `lookup-search` shows `Looking in your book…` until the reply begins.
- `lookup-cite` shows a page number after a sentence, corrected if the words are on another page, and never the words.
- `lookup-removed` leaves out a page that the tutor was never given.
- `lookup-move` goes on to another Concept, and drops the open question without a result.

## How to get to it (user POV)

- In a Thread of the sample, ask about something from another part of the book, or ask for another Concept.

## Driving it with verify.mjs

Preconditions:

- The sample is loaded and open. Run `$V compose exec -T app load-sample`, `$V open /`, `$V click link "Abstract Algebra (sample)"` and `$V wait "9 new concepts are on your map."`.

- **Looking.** Run `$V send "What is a normal subgroup?" "$($V find '{"search": ["normal subgroup"]}')" "$($V turn asks_fact 'Its cosets agree [p. 99 "A subgroup H of a group G is normal"].')"`, `$V wait "Looking in your book…"` and `$V proof lookup-looking`. The picture shows the line under the Learner's message, and no reply yet.
- **Cited.** The tutor gave page 99, and the words are on page 125. Run `$V reply "Its cosets agree (p. 125)."`, `$V finished`, `$V gone "Looking in your book…"` and `$V proof lookup-cited`. The number is the corrected one. The picture shows it after the sentence.
- **Removed.** Run `$V send "And simple?" "$($V turn asks_fact 'It has no normal subgroup [p. 999 "words from a page that nobody gave"].')"`, `$V reply "It has no normal subgroup."` and `$V finished`. The number is gone.
- **Moved.** Run `$V send "Ask me" "$($V turn other 'What is a coset?' 'What is a left coset?')"`, `$V finished`, `$V send "Let us do kernels" "$($V find '{"concept": "Kernel of a homomorphism"}')" "$($V turn other 'What is a kernel?' 'What is the kernel of a homomorphism?')"`, `$V reply "What is a kernel?"`, `$V finished` and `$V rows log`. Prints no `"question": "What is a left coset?"`, because that question was dropped.
- **Answered there.** Run `$V send "What goes to e." "$($V turn right 'Right.')"`, `$V reply "Right."`, `$V finished` and `$V rows log`. Prints `"outcome": "pass"` and `"question": "What is the kernel of a homomorphism?"`.

## Gotchas

- The scripts are on the page inside the Learner's message. Use `reply` for the tutor's words.
- `send` takes one script for each request: one for each lookup, then one for the reply.
- A part of a script takes 1.5 seconds to come, which is when to look for `Looking in your book…`.
