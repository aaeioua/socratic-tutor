# Instructions

A page beside the left column where the Learner writes how the tutor should write, with one tab for this Project and one for every Project. Each text is saved while they write, and the page says so. Beside the box it says what the text controls and what nothing here can change. The tutor gets both texts with the next message in every Thread. Below the text are three settings: when the tutor explains in full, whether it asks for reasons, and who leads a new Thread. In a Project, each follows the one for every Project until it is changed.

## Sub-features

- `instructions-empty` shows both texts empty at first, with what they control and what they can't change.
- `instructions-saved` saves a text and says from when it holds.
- `instructions-both` keeps the two texts apart, and the one for every Project is there in another Project.
- `instructions-sent` gives the tutor both, and then what they were changed to.
- `instructions-too-long` refuses a text that is too long, with the limit, and keeps the one before it.
- `settings-followed` shows the three settings of a Project, each the same as for every Project, with its value.
- `settings-steps` has the tutor explain in full after the first failed reply, also in a Project that follows the others.
- `settings-lead` has the tutor lead a new Thread, and leaves the others as they are.
- `instructions-narrow` opens from the menu in a narrow window.

## How to get to it (user POV)

- Choose `Instructions` in the left column, under the Sources.

## Driving it with verify.mjs

Preconditions:

- The database is empty.
- Two Projects. Run `$V project Topology`, `$V project Algebra`, `$V send "Teach me about groups"` and `$V finished`.

- **Open.** Run `$V click link "Instructions"`, `$V wait "Saved as you write."`, `$V proof instructions-empty` and `$V look`. Prints `This changes how the tutor writes: its language, tone, length, level, examples, notation and emphasis.`, `Nothing you write here changes these:`, `A new thread doesn't remember earlier ones`, `tab "Algebra"` and `tab "Every project"`. The picture shows a page beside the left column, without the right panel, with an empty box and the text about it below.
- **For this Project.** Run `$V fill "How the tutor should write" "Use examples from chess."`, `$V wait "Saved. It holds from your next message, in every thread of this project."` and `$V proof instructions-saved`. The picture shows the text in the box, and under it that it is saved.
- **For every Project.** Run `$V click tab "Every project"`, `$V fill "How the tutor should write" "Write in Dutch."`, `$V wait "Saved. It holds from your next message, in every thread."` and `$V rows settings`. Prints `"instructions": "Write in Dutch."`. Run `$V rows projects`. Prints `"instructions": "Use examples from chess."`. Prints no `Write in Dutch.`.
- **In a Thread under way.** Run `$V open /`, `$V click link "Algebra"`, `$V wait "Teach me about groups"`, `$V send "Go on"`, `$V finished` and `$V rows messages`. Prints `Write in Dutch.` and `Use examples from chess.`.
- **Changed.** Run `$V click link "Instructions"`, `$V wait "Saved as you write."`, `$V fill "How the tutor should write" ""`, `$V wait "Saved. It holds"`, `$V open /`, `$V click link "Algebra"`, `$V wait "Teach me about groups"`, `$V send "And now"`, `$V finished` and `$V rows messages`. Prints `replace all Instructions that you were given before.`.
- **In another Project.** Run `$V open /`, `$V click link "Topology"`, `$V click link "Instructions"`, `$V wait "Saved as you write."`, `$V click tab "Every project"`, `$V proof instructions-both` and `$V eval '[...document.querySelectorAll("textarea")].map((box) => box.value).join("|")'`. Prints `"|Write in Dutch."`. The picture shows the tab for every Project, with "Write in Dutch." in the box.
- **Too long.** Run `$V fill "How the tutor should write" "$(printf 'x%.0s' {1..10001})"`, `$V wait "This isn't saved. It has 10,001 characters, and more than 10,000 would leave too little room for the thread."`, `$V proof instructions-too-long` and `$V rows settings`. Prints `"instructions": "Write in Dutch."`. The picture shows the reason in red under the box, which has a red edge and scrolls.
- **Settings that a Project follows.** Run `$V open /`, `$V click link "Algebra"`, `$V click link "Instructions"`, `$V wait "What the tutor does"`, `$V click tab "Every project"`, `$V pick "Explain in full" "After 1"`, `$V click tab "Algebra"` and `$V look`. Prints `combobox "Explain in full" value="Same as every project: after 1 failed reply"`, `combobox "Ask for the reason after a right answer" value="Same as every project: on"` and `combobox "Who leads a new thread" value="Same as every project: you"`.
- **Changed for this Project.** Run `$V pick "Ask for the reason after a right answer" "Off"`, `$V pick "Who leads a new thread" "The tutor"`, `$V eval 'document.querySelector("main select").scrollIntoView()'` and `$V proof settings-followed`. The picture shows the three settings under the text, with what each does: the first says "Same as every project: after 1 failed reply", the second "Off" and the third "The tutor". Run `$V rows projects`. Prints `"asksReasons": false` and `"leadsNewThread": "tutor"`. Run `$V rows settings`. Prints `"explainAfter": 1`. Prints no `asksReasons`.
- **A new Thread.** Run `$V click link "New thread"`, `$V send "Something new"`, `$V finished`, `$V look` and `$V proof settings-lead`. The picture shows "Tutor leads" chosen above the message box. Run `$V click link "Teach me about groups"`, `$V wait "And now"` and `$V look`. Prints `radio "You lead" checked`.
- **In a Thread on a Concept.** Run `$V compose exec -T app load-sample`, `$V open /`, `$V click link "Abstract Algebra (sample)"`, `$V wait "9 new concepts are on your map."`, `$V send "Hi" "$($V turn other 'What is a coset?' 'What is the left coset $gH$?')"`, `$V finished`, `$V send "A subgroup." "$($V turn wrong 'It is all the products $gh$. And here?' 'What is $eH$?')"`, `$V finished` and `$V rows messages`. Prints `Stop questioning. Explain the full answer`.
- **In a narrow window.** Run `$V resize 390 800`, `$V open /`, `$V click link "Algebra"`, `$V click button "Open the menu"`, `$V click link "Instructions"`, `$V wait "Saved as you write."` and `$V proof instructions-narrow`. The picture shows the tabs, the box and the text in one column, with nothing cut off. Run `$V resize 1400 900` and `$V wait "New thread"`. The left column is back.

## Gotchas

- The scripted model doesn't follow Instructions. `npm run cases` tries that with the real one.
- `rows messages` shows what the model was sent, in `sent`.
- A text is saved 0.8 seconds after the last key, or at once when the Learner leaves the box.
