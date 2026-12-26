# Review

When mastered Concepts are Due, or a Part of one was missed, a line above the Thread says how many there are to review, never more than five. "Start" opens a Thread of its own, in which the tutor begins by itself and asks one question on each Concept. After the last it is done. If the Learner leaves in between, the line has them go on where they were. If the first question couldn't be written, or was stopped before its first word, the Thread says that the Review hasn't begun, with a Begin button.

## Sub-features

- `review-offer` shows how many questions there are to answer, and nothing if there are none.
- `review-begun` opens the Review with the book closed, says which question it is on, and has no choice of who leads.
- `review-left` offers to go on with a Review that isn't finished.
- `review-missed` helps after a miss, and goes on after "Just tell me".
- `review-done` says that the Review is done.

## How to get to it (user POV)

- Open a Project with something to review, and press Start in the line above the Thread.
- For an earlier Review, choose it in the list of Threads.

## Driving it with verify.mjs

Preconditions:

- The sample is loaded and open. Run `$V compose exec -T app load-sample`, `$V open /`, `$V click link "Abstract Algebra (sample)"` and `$V wait "9 new Concepts are on your map."`.

- **Nothing to review.** Run `$V click button "Left and right cosets 0 of 3 Parts passed"`, `$V click button "I know this"`, `$V wait "Next Review: "` and `$V look`. Prints `Mastered`. Prints no `to review`.
- **The offer.** The page stays open for 90 days. Run `$V click button "All Concepts"`, `$V click button "Cosets partition the group"`, `$V click button "I know this"`, `$V wait "Next Review: "`, `$V later 90`, `$V wait "2 to review" 15`, `$V proof review-offer` and `$V look`. Prints `2 to review` and `button "Start a Review"`. The picture shows one quiet line above the Thread, with a Start button.
- **Begun.** Run `$V click button "Start a Review"`, `$V wait "Review, question 1 of 2"`, `$V reply "Go on."`, `$V finished`, `$V proof review-begun` and `$V look`. Prints `Review, question 1 of 2`. Prints no `Tutor leads`, `to review` and `Due for Review now`. The picture shows the tutor's reply first, without a message before it, and the right panel closed.
- **The next question.** Run `$V send "Ready" "$($V turn other 'What is 2+H?' 'What is 2+H?')"`, `$V finished`, `$V send "A coset." "$($V turn right 'Right. Do they overlap?' 'Do two cosets overlap?')"`, `$V finished` and `$V wait "Review, question 2 of 2"`. `Review, question 2 of 2` shows.
- **Left.** Run `$V click link "New Thread"`, `$V wait "1 to review"`, `$V proof review-left` and `$V look`. Prints `1 to review` and `button "Go on with your Review"`. The picture shows the line above an empty Thread, with a "Go on" button.
- **Gone on with.** Run `$V click button "Go on with your Review"`, `$V wait "Review, question 2 of 2"`, `$V send "Yes." "$($V turn wrong 'Not so. Try two.' 'Do these two overlap?')"`, `$V finished`, `$V wait "Missed:"`, `$V proof review-missed` and `$V look`. Prints `Review, question 2 of 2` and `button "Just tell me"`. The picture shows the miss under the answer.
- **Done.** Run `$V click button "Just tell me"`, `$V wait "Review, done"`, `$V finished`, `$V proof review-done` and `$V look`. Prints `Review, done`. Prints no `button "Just tell me"`. The picture shows the Review as done, with the list of Threads naming it by its date.
- **Saved.** Run `$V rows threads`. Prints `"reviewDone": true`.

## Gotchas

- The tutor begins without a message, so the scripted model says `Go on.` there and asks its first question only after the next one.
- No step here has the first question fail, because its script can't be written into a message. `convex/reviews.test.ts` does.
- `later` moves only the page's clock. Loading a page puts it right again, and then only a missed Part is on offer.
- What the scripted model writes doesn't show whether the real one asks fresh questions. `npm run cases` does.
