# Tutoring

In a Thread on a Concept, the tutor asks a question, judges the answer, and goes on from there. While a question is open, the Learner can press "Just tell me". A switch above the message box says who leads, and a line in the Thread marks each change. How the tutor judged and what it expects never show.

So far only the sample Project has Threads on a Concept.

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

- The sample is loaded and open, and this shell function is defined. It writes the script of a reply: how the message is judged, what the Learner sees, and the question it asks, if any.

```
turn() { node -e 'const [kind, says, question] = process.argv.slice(1); const line = (tag, data) => `<${tag}>${JSON.stringify(data)}</${tag.split(" ")[0]}>`; console.log(JSON.stringify([line("judge", { check: "SECRET", misjudged: false, kind }), 1500, "\n" + says, 1500, ...(question ? ["\n" + line("asked part=\"1\"", { question, expects: "SECRET" })] : [])]))' "$@"; }
$V compose exec -T app load-sample
$V open / && $V click link "Abstract Algebra (sample)" && $V wait "9 new Concepts are on your map."
```

- **Question.** Run `$V look`, `$V send "Hi" "$(turn other 'What is a coset?' 'What is a left coset of H in G?')"`, `$V reply "What is a coset?"`, `$V finished` `$V proof tutoring-asking` and `$V look`. The first `look` prints no `button "Just tell me"`, and the last one does.
- **Hidden.** Run `$V eval '[...document.querySelectorAll("li[aria-label=Tutor]")].some((item) => item.innerText.includes("SECRET"))'`. Prints `false`.
- **Wrong answer.** Run `$V send "Two." "$(turn wrong 'Not so. How many are there?' 'How many left cosets has H in G?')"`, `$V finished` and `$V rows log`. Prints one row, a `miss` with the question `What is a left coset of H in G?`. "Just tell me" is still there.
- **Tutor leads.** Run `$V click text "Tutor leads"`, `$V wait "The tutor leads from here"` and `$V proof tutoring-lead`. The line is under the last reply.
- **Just tell me.** Run `$V click button "Just tell me"`, `$V reply "Go on."`, `$V finished` and `$V proof tutoring-told`. The line is above "Just tell me" in the Thread, and the button is gone. `$V rows log` still prints one row, because a question gives one result.
- **Stopped.** Run `$V send "Next" "$(turn other 'Another one?' 'What is the index of H in G?')"`, `$V reply "Another one?"`, `$V click button "Stop"`, `$V wait "Stopped."` and `$V look`. Prints no `button "Just tell me"`. `$V rows messages` has the reply first, `stopped` and with `judged`.

## Gotchas

- The script is on the page inside the Learner's message, so `wait` and `gone` find its words there. Look for `button "Just tell me"` in what `look` prints.
- The last part of a script takes 1.5 seconds to come, which is when to press Stop.
- Each `load-sample` adds another Project with the same name.
