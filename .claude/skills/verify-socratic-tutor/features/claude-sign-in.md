# Claude sign-in

Replies come from the Learner's own Claude subscription. In a new install, the [first run](first-run.md) says how to sign in. After that, a line at the top of every page does while they are signed out, and so does each message that wasn't answered. This file, that one and [The sign-in ends](sign-in-ends.md) are the only ones that run the real `server/claude.ts`.

## Sub-features

- `sign-in-notice` says on opening the app that it isn't signed in, and goes away once it is.
- `sign-in-needed` explains, on the message, that the app isn't signed in.
- `sign-in-status` says in the terminal who is signed in.
- `sign-in-start` prints an address to open and asks for the code.
- `sign-in-reply` answers with Claude once signed in.
- `sign-in-chapters` makes a first guess at a book's Chapters, and says how to sign in.

## How to get to it (user POV)

- Open the app while signed out, and come back to the page after signing in.
- Send a message before signing in.
- Run `podman compose exec app claude-login` in the app's folder, or `claude-login status` in place of `claude-login`.

## Driving it with verify.mjs

Preconditions:

- The instance was started with `$V up --model claude`.
- The [first run](first-run.md) is over, and a new Project is open. Run `$V started` and `$V project "Signed out"`.

- **On opening.** Run `$V open /`, `$V wait "podman compose exec app claude-login"` and `$V proof signed-out-on-opening`. The line at the top has the command to run.
- **Not signed in.** Run `$V click link "Signed out"`, `$V send "Hello"`, `$V wait "Not answered. The app isn't signed in to Claude."`, `$V proof signed-out` and `$V look`. Prints `button "Send again"` and `button "Edit"`.
- **Status.** It exits 1, which is right when signed out. Run `! $V compose exec -T app claude-login status`. Prints `"loggedIn": false`.
- **Start signing in.** It exits 1 when the time is up. Run `! $V compose exec -T app timeout 6 claude-login`. Prints `claude.ai`, in an address, and `Paste code here`.
- **Chapters without a model.** Run `$V open /new`, `$V choose "$($V pdf Algebra book 10)"`, `$V wait "these chapters are a first guess"`, `$V proof chapters-signed-out` and `$V look`. Prints `Preface`, `Groups`, `Rings`, `Answers` and `Index`: every entry of the outline is a Chapter. Run `$V click button "Try again now"` and `$V wait "these chapters are a first guess"`. It gives the same again.

## Gotchas

- `sign-in-reply`, and the line at the top going away, need the developer's own account, so no step drives them. Report them as not driven unless the developer signs this instance in. Then `$V send "Hello"` and `$V finished` show a reply, and `$V rows messages` gives its `model`.
- Under Docker, the command on the page has `docker` in place of `podman`.
- Signing in needs a terminal that can be typed in, so an agent can't finish it. The developer runs `$V compose exec app claude-login` in one.
- `down` removes the instance's sign-in with its volumes. The developer's own sign-in is in the volume `socratic-tutor_claude`, which stays out of this.
- A script after a message does nothing here. Claude would read it as text.
- A real reply uses the developer's allowance.
