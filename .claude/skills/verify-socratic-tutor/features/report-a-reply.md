# Report a reply

Under the tutor's latest reply is "Something's wrong with this reply". An older reply has a small flag for the same. Either opens three choices: judged me wrongly, wrong or badly cited, or not helpful. The first reply in a Review judged nothing, so it has only the last two. The reply then says what was reported, and can be exported as a file, with a warning that it may quote the book. "Judged me wrongly" also asks the tutor to check again, in the Thread. If the tutor agrees, the line under the answer says that its result was withdrawn, and the Concept's status is worked out without it.

## Sub-features

- `report-choices` opens the three choices, under the latest reply and older ones.
- `report-kept` shows what was reported, and the export.
- `report-held` leaves the result when the tutor holds its position.
- `report-withdrawn` withdraws the result when the tutor agrees.

## How to get to it (user POV)

- Press "Something's wrong with this reply" under the last reply, or the flag under an older one, and choose what is wrong.
- Or write to the tutor that it judged an answer wrongly.

## Driving it with verify.mjs

Preconditions:

- The sample is loaded and open. Run `$V compose exec -T app load-sample`, `$V open /`, `$V click link "Abstract Algebra (sample)"` and `$V wait "9 new concepts are on your map."`.

- **The choices.** Run `$V send "Hi" "$($V turn other 'What is a coset?' 'What is the left coset $gH$?')"`, `$V finished`, `$V click button "Something's wrong with this reply"`, `$V wait "Judged me wrongly"`, `$V proof report-choices` and `$V look`. Prints `button "Judged me wrongly"`, `button "Wrong or badly cited"`, `button "Not helpful"` and `button "Cancel"`. The picture shows the choices under the reply.
- **Not helpful.** Run `$V click button "Not helpful"`, `$V wait "You reported: not helpful."`, `$V proof report-kept` and `$V look`. Prints `The file may quote your book.` and `button "Export"`. The picture shows what was reported under the reply, with Export beside it and a small flag.
- **Held.** The scripted model answers "Go on." to what the button sends, which admits nothing. Run `$V send "All the gh." "$($V turn wrong 'Not so.')"`, `$V finished`, `$V wait "Missed: forming left"`, `$V click text "Something's wrong with this reply"`, `$V click button "Judged me wrongly"`, `$V wait "I think you judged me wrongly when I wrote “All the gh."`, `$V reply "Go on."`, `$V finished`, `$V proof report-held` and `$V look`. Prints `Missed:`, `You reported: judged me wrongly.` and `Go on.`. Prints no `Withdrawn:`. The picture shows the dispute as a message of the Learner's, with the tutor's reply under it.
- **Withdrawn.** Run `$V send "But all the gh is right." '["<judge>{\"check\": \"-\", \"misjudged\": true, \"misjudged_answer\": \"All the gh\", \"pages\": \"enough\", \"kind\": \"pushback\"}</judge>\n", "You were right."]'`, `$V reply "You were right."`, `$V finished`, `$V wait "Withdrawn: forming left"`, `$V click text "Withdrawn:"`, `$V wait "Not asked again yet"`, `$V click text "Not asked again yet"`, `$V wait "Withdrawn, because the tutor found that it had judged this wrongly."`, `$V proof report-withdrawn` and `$V look`. Prints `Not started` and `All the gh.`. The picture shows the withdrawn line under the answer, three grey bars above the Thread, and the answer as withdrawn in the Concept's details.
- **Saved.** Run `$V rows flaggedReplies`. Prints `"model": "fake-1"`. Prints `"reasons":`. Run `$V rows log`. Prints `"type": "withdrawal"`.

## Gotchas

- The scripted model can't be told what to answer to "Judged me wrongly", because the button sends its own words. So the withdrawal here is by a dispute in the Learner's own words.
- "Judged me wrongly" can't be pressed while a reply is being written.
- The older reply's flag has the same name as the button under the latest. Only the latter is text on the page, so `click text` finds it.
- Export saves a file through the browser, which `run` doesn't check.
