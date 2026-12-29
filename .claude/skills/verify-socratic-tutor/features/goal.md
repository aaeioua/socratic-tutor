# Start from a goal

Without a book, the Learner writes what they want to learn. A Thread opens at once and says that a Concept Map is being drafted, then how many Concepts there are. The tutor teaches them from general knowledge. A Source that is added later joins the same map. The goal can be read, written and changed in Project settings, where Concepts can be added for it.

## Sub-features

- `goal-start` starts a Project from a goal, names it, and drafts its map in the Thread.
- `goal-failed` keeps the goal, with the reason and a way to try again, when no model answers.
- `goal-refused` says why there is no map for a goal, and asks for another.
- `goal-concepts` lists and draws the Concepts under "For your goal".
- `goal-book-tab` offers to add a Source where the book would be.
- `goal-source` matches a Chapter of a Source that was added later against the map.
- `goal-settings` changes the goal without changing the map, and adds Concepts for it.

## How to get to it (user POV)

- Choose `New project`, write under "What do you want to learn?", and press `Start from this`.
- Choose `Project settings` in the left column, for a Project that has started.

## Driving it with verify.mjs

Preconditions:

- The page for a new Project is open. Run `$V open /new`.

- **Start.** Run `$V proof goal-new`, `$V fill "What do you want to learn?" "Knots, from the start."`, `$V click button "Start from this"`, `$V wait "Drafting a concept map for your goal"`, `$V proof goal-drafting` and `$V look`. Prints `textbox "Your message"`. The picture shows a Thread that says the map is being drafted, and that the tutor teaches from general knowledge, with the message box ready.
- **Drafted.** Run `$V wait "3 concepts for your goal are on your map."`, `$V proof goal-drafted` and `$V look`. Prints `button "About Knots"`, `button "See them"` and `link "Add a source"`. The picture shows how many Concepts there are, and an offer to begin with the first.
- **The Concepts.** Run `$V click button "See them"`, `$V wait "For your goal"`, `$V proof goal-concepts` and `$V look`. Prints `button "First idea of Knots"`, `button "Second idea of Knots"` and `button "Third idea of Knots"`. Run `$V click button "Second idea of Knots"`, `$V wait "Can explain the second idea of Knots."`, `$V proof goal-details` and `$V look`. Prints `Needs`, `First idea of Knots`, `Leads to` and `Third idea of Knots`. Run `$V click button "All concepts"` and `$V wait "For your goal"`. The list is back.
- **The Book tab.** Run `$V click tab "Book"`, `$V proof goal-book-tab` and `$V look`. Prints `link "Add a source"`.
- **A reply.** Run `$V send "What is a knot?"`, `$V finished` and `$V rows messages`. Prints `Learner has no book yet.`.
- **A Source later.** Run `$V open /`, `$V click link "About Knots"`, `$V click link "Add a source"`, `$V choose "$($V pdf "Knot book" book 10)"`, `$V wait "10 pages, 2 chapters"`, `$V click button "Start Groups"`, `$V wait "1 already on your map, 1 new."`, `$V click button "See them"`, `$V click button "All concepts"`, `$V proof goal-source` and `$V look`. Prints `First idea of Knots`. The picture shows the first Concept still for the goal with the others, and only the new one under the Chapter.
- **Settings.** Run `$V click link "Project settings"`, `$V wait "What you want to learn"`, `$V proof goal-settings`, `$V fill "What you want to learn" "Braids"`, `$V wait "Saved."` and `$V rows projects`. Prints `"goal": "Braids"`. Run `$V rows concepts`. Prints no `First idea of Braids`.
- **Add Concepts for it.** Run `$V click button "Add concepts for this goal"`, `$V wait "Looking for the concepts that this goal needs"`, `$V wait "1 already on your map, 3 new."`, `$V proof goal-added` and `$V rows concepts`. Prints `First idea of Braids`. Prints no `"deleted": true`.
- **Failed.** Run `$V open /new`, `$V fill "What do you want to learn?" "Busy tides"`, `$V click button "Start from this"`, `$V wait "Your goal is saved, but its concept map hasn't been drafted."`, `$V proof goal-failed`, `$V click button "Try again now"` and `$V wait "3 concepts for your goal are on your map."`. The picture shows the reason, that the app tries again by itself, and Try again now.
- **Refused.** Run `$V open /new`, `$V fill "What do you want to learn?" "nothing much"`, `$V click button "Start from this"`, `$V wait "There is no concept map for this goal."`, `$V proof goal-refused`, `$V fill "What do you want to learn?" "Clouds"`, `$V click button "Draft a map for this"` and `$V wait "3 concepts for your goal are on your map."`. The picture shows why, and a box with the goal in it.
- **In a narrow window.** Run `$V resize 390 800`, `$V open /new`, `$V proof goal-narrow`, `$V resize 1400 900` and `$V wait "New project"`. The picture shows the goal's box, then the way to add a file, with nothing cut off.

## Gotchas

- The scripted model names Concepts after the goal's words up to the first full stop or comma, takes three seconds, makes no map of a goal that says "nothing", and fails every other time for one that says "busy". Its replies don't show how the tutor teaches without a book: `npm run cases` tries that with the real one.
- Of a Chapter that is found later, its first page is matched to the first Concept on the map.
