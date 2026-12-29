# Edit the last message

Under the Learner's last message is "Edit", once its reply has ended. The new version takes the message's place, the old reply goes, and the tutor replies again. If the old version had a result, that is withdrawn. An answer in the new version isn't counted, because the Learner has seen the reply.

## Sub-features

- `edit-open` puts the message in a text box, says what an edit does, and can be cancelled.
- `edit-replaced` shows the new version and its reply in place of the old ones.
- `edit-last-only` offers this for no other message, and not while a reply is being written.
- `edit-withdrawn` says in the Concept's details why neither answer counts.

## How to get to it (user POV)

- Press "Edit" under your last message, change it, and press "Replace".

## Driving it with verify.mjs

Preconditions:

- The sample is loaded and open. Run `$V compose exec -T app load-sample`, `$V open /`, `$V click link "Abstract Algebra (sample)"` and `$V wait "9 new concepts are on your map."`.

- **Opened.** Run `$V send "Hi" "$($V turn other 'What is a coset?' 'What is the left coset $gH$?')"`, `$V finished`, `$V send "All the hg." "$($V turn wrong 'Not so.')"`, `$V reply "Not so."`, `$V finished`, `$V wait "Missed: forming left"`, `$V click button "Edit"`, `$V wait "The tutor will reply again"`, `$V proof edit-open` and `$V look`. Prints `button "Replace"` and `button "Cancel"`. The picture shows the message in a text box, with what an edit does and two buttons under it.
- **Cancelled.** Run `$V click button "Cancel"`, `$V gone "The tutor will reply again"` and `$V reply "Not so."`. The old reply stays.
- **Replaced.** Without a script the reply is "Go on.", which judges the message as no answer. Run `$V click button "Edit"`, `$V fill "Edit your message" "All the gh."`, `$V click button "Replace"`, `$V reply "Go on."`, `$V finished`, `$V gone "Missed: forming left"`, `$V gone "All the hg."`, `$V proof edit-replaced` and `$V eval 'document.querySelectorAll("li[aria-label=You]").length'`. Prints `2`. The picture shows the new version with "Go on." under it, and no line about a result.
- **Not while a reply is written.** Run `$V send "All the gh, again." '["<judge>{\"check\": \"-\", \"misjudged\": false, \"pages\": \"enough\", \"kind\": \"right\"}</judge>\n", "Right ", 4000, "you are."]'`, `$V reply "Right"` and `$V look`. Prints no `button "Edit"`.
- **Not counted.** Run `$V reply "Right you are."`, `$V finished`, `$V wait "Not counted: forming left"`, `$V click text "Not counted:"`, `$V wait "Asked, not passed"`, `$V click text "Asked, not passed"`, `$V wait "Withdrawn, because you edited this message."`, `$V wait "Not counted, because you edited a message about this question, or said that its photo was misread, after seeing the reply."`, `$V proof edit-withdrawn` and `$V look`. Prints `Learning`. The picture shows both answers in the Concept's details, one withdrawn and one not counted.
- **Saved.** Run `$V rows log`. Prints `"by": "edit"`.

## Gotchas

- A message that got no reply has an "Edit" of its own, which goes with "Send again". See [Replies](replies.md).
- A message sent before the app could do this has no "Edit".
