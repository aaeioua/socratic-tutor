# Through a Chapter

Once a started Chapter's Concepts are found, its Thread offers one to begin with. Until then the line above the Thread names the Chapter, and from then on the Concept. When the tutor leads and the Learner has mastered a Concept, the tutor goes on to the next in the same reply. "Work on this" in a Concept's details has the next message begin that Concept, in the open Thread or in a new one. From a Review it always opens a new one.

## Sub-features

- `through-offer` offers the first Concept, and begins it with one press.
- `through-work-on` chooses another Concept from its details, for the open Thread.
- `through-next` goes on to the next Concept once one is mastered.
- `through-new-thread` opens a Thread on a Concept when none is open.

## How to get to it (user POV)

- Start a Chapter, wait for its Concepts, and press Begin in its Thread.
- In the Concepts tab, open a Concept and press "Work on this".

## Driving it with verify.mjs

Preconditions:

- A Chapter's Concepts have been found, and its Thread is open. Run `$V open /new`, `$V choose "$($V pdf Algebra book 10)"`, `$V wait "10 pages, 2 chapters"`, `$V click button "Start Rings"` and `$V wait "You could begin with"`.

- **Offer.** Run `$V proof through-offer` and `$V look`. Prints `Rings`, `You could begin with Idea on page 5.` and `button "Begin Idea on page 5"`. The picture shows the Chapter's name above the Thread, without bars.
- **Begin.** Run `$V click button "Begin Idea on page 5"`, `$V reply "Go on."`, `$V finished`, `$V proof through-begun` and `$V look`. Prints `Let's begin with Idea on page 5.` and `button "Idea on page 5"`. Prints no `You could begin with`. The picture shows the Concept's name above the Thread, with two grey bars.
- **Work on this.** Run `$V click button "Idea on page 5 0 of 2 parts passed"`, `$V wait "This thread is on it."`, `$V click button "All concepts"`, `$V click button "Idea on page 6"`, `$V click button "Work on this"`, `$V wait "Your next message in this thread begins it."`, `$V proof through-chosen` and `$V look`. Prints `Your next message begins Idea on page 6.` and `button "Begin Idea on page 6"`. Run `$V click button "Begin Idea on page 6"`, `$V finished` and `$V wait "This thread is on it."`. `This thread is on it.` shows.
- **The next one.** The third pass masters this Concept, and the question that comes with it is on the next. Run `$V click text "Tutor leads"`, `$V wait "The tutor leads from here"`, `$V send "Go" "$($V turn other 'What does it say?' 'What does 6 say?')"`, `$V finished`, `$V send "A" "$($V turn right 'Right. Why?' 'Why does 6 hold?' 2)"`, `$V finished`, `$V send "B" "$($V turn right 'Right. Again?' 'What does 6 say of 2?')"`, `$V finished`, `$V send "C" "$($V turn right 'Mastered. On to page 5.' 'What does 5 say?')"`, `$V finished`, `$V wait "Mastered"`, `$V proof through-next` and `$V click button "Idea on page 5 0 of 2 parts passed"`. The picture shows page 5 above the Thread, and page 6 as mastered on the right.
- **In a new Thread.** Run `$V click link "New thread"`, `$V click button "Work on this"`, `$V wait "Your next message begins"`, `$V proof through-new-thread` and `$V look`. Prints `link "Idea on page 5" aria-current=page`, `link "Rings"` and `button "Begin Idea on page 5"`.
- **Saved.** Run `$V rows threads`. Prints `"title": "Idea on page 5"` and `"title": "Rings"`.

## Gotchas

- What the scripted model writes doesn't show whether the real one keeps to its instructions. `npm run cases` does.
- Page 6 needs page 5, but the Learner may choose it first. After it, the tutor goes back to page 5.
