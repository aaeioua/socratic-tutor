# The sign-in ends

A Claude sign-in ends after about four weeks, and using it doesn't extend it. In its last three days, a line at the bottom of the left column says when, and has the command that signs in again. This runs the real `server/claude.ts`.

## Sub-features

- `ends-soon` says when the sign-in ends and what to run, on every page.
- `renewed` takes the line away once the Learner has signed in again, also on an open page.
- `ended` puts the line at the top that says the app isn't signed in, in place of this one.

## How to get to it (user POV)

- Open any page in the last three days, or leave one open until then. In a narrow window, the line is in the menu.

## Driving it with verify.mjs

Preconditions:

- The instance was started with `$V up --model claude`.
- The database is empty.
- The [first run](first-run.md) is over. Run `$V started`.

- **About to end.** The sign-in is made up, with an end in two days. Run `$V signin 2`, `$V open /settings`, `$V wait "Your Claude sign-in ends on"`, `$V gone "The app isn't signed in to Claude"` and `$V proof sign-in-ends`. The picture shows the line at the bottom of the left column, with the day, the time and the whole command, above the theme.
- **In a narrow window.** Run `$V resize 800 900`, `$V click button "Open the menu"`, `$V wait "Your Claude sign-in ends on"` and `$V proof sign-in-ends-narrow`. The picture shows the same line in the menu. Run `$V press Escape`, `$V resize 1400 900` and `$V wait "Your Claude sign-in ends on"`. It is back in the left column.
- **Signed in again.** The page stays open. Run `$V signin 28`, `$V gone "Your Claude sign-in ends on" 90` and `$V proof sign-in-renewed`. The picture shows neither line.
- **Ended.** Run `$V signin -1`, `$V open /settings`, `$V wait "podman compose exec app claude-login"`, `$V gone "Your Claude sign-in ends on"` and `$V proof sign-in-ended`. The picture shows the line at the top, and none in the left column. Run `$V compose exec -T app rm /claude/.credentials.json`, `$V open /` and `$V wait "podman compose exec app claude-login"`. The app is signed out again.

## Gotchas

- The sign-in is made up. A Project with work that waits for a model would go on with it and send it to Claude, which is why there must be none.
- Under Docker, the command on the page has `docker` in place of `podman`.
- An open page looks again once an hour, and each minute while it shows either line. Coming back to its window makes it look at once.
