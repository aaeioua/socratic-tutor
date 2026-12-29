# Tutoring

In a Thread on a Concept, the tutor asks a question, judges the answer, and goes on from there. While a question is open, the Learner can press "Just tell me". A switch above the message box says who leads, and a line in the Thread marks each change. How the tutor judged and what it expects never show.

The Threads of the sample Project start on a Concept. How any other Thread gets to one is in [Through a Chapter](through-a-chapter.md).

## Sub-features

- `tutoring-sample` adds the sample Project with one command.
- `tutoring-question` shows "Just tell me" once a question is open, and hides it while a reply is written and when nothing is open.
- `tutoring-hidden` keeps the judgement and the expected answer off the page, also while a reply is written.
- `tutoring-tell` closes the question.
- `tutoring-lead` switches between "You lead" and "Tutor leads".
- `tutoring-stop` keeps the judgement of a stopped reply, and opens no question.

## How to get to it (user POV)

- Run `podman compose exec app load-sample`, open `Abstract Algebra (sample)`, choose a Thread and write a message.

## Driving it with verify.mjs

Preconditions:

- The sample is loaded and open. Run `$V compose exec -T app load-sample`, `$V open /`, `$V click link "Abstract Algebra (sample)"` and `$V wait "9 new concepts are on your map."`.

- **Question.** Run `$V look`. Prints no `button "Just tell me"`. Run `$V send "Hi" "$($V turn other 'What is a coset?' 'What is a left coset of H in G?')"`, `$V reply "What is a coset?"`, `$V finished`, `$V proof tutoring-asking` and `$V look`. Prints `button "Just tell me"`.
- **Hidden.** The script judged the message "As expected." and expects "The right answer.". Run `$V eval '[...document.querySelectorAll("li[aria-label=Tutor]")].some((item) => /As expected|The right answer/.test(item.innerText))'`. Prints `false`.
- **Wrong answer.** Run `$V send "Two." "$($V turn wrong 'Not so. How many are there?' 'How many left cosets has H in G?')"`, `$V finished` and `$V rows log`. Prints `"outcome": "miss"` and `"question": "What is a left coset of H in G?"`. Run `$V look`. Prints `button "Just tell me"`.
- **Tutor leads.** Run `$V click text "Tutor leads"`, `$V wait "The tutor leads from here"` and `$V proof tutoring-lead`. The picture shows the line under the last reply.
- **Just tell me.** Run `$V click button "Just tell me"`, `$V reply "Go on."`, `$V finished`, `$V proof tutoring-told` and `$V look`. Prints `The tutor leads from here`, `Just tell me` and `Go on.`. Prints no `button "Just tell me"`. Run `$V rows log | grep -c "What is a left coset of H in G?"`. Prints `2`, because a question gives one result, and an entry for how it ended.
- **Stopped.** Run `$V send "Next" "$($V turn other 'Another one?' 'What is the index of H in G?')"`, `$V reply "Another one?"`, `$V click button "Stop"`, `$V wait "Stopped."` and `$V look`. Prints no `button "Just tell me"`. Run `$V rows messages`. Prints `"judged":` and `"status": "stopped"`.

## Gotchas

- The script is on the page inside the Learner's message, so `wait` and `gone` find its words there. Look for `button "Just tell me"` in what `look` prints.
- The last part of a script takes 1.5 seconds to come, which is when to press Stop.
- Each `load-sample` adds another Project with the same name.
