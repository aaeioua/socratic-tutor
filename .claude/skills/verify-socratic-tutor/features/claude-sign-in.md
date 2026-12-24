# Claude sign-in

Replies come from the Learner's own Claude subscription. Until they sign in, a line at the top of every page says how to, and so does each message that wasn't answered. This is the only file that runs the real `server/claude.ts`.

## Sub-features

- `sign-in-notice` says on opening the app that it isn't signed in, and goes away once it is.
- `sign-in-needed` explains, on the message, that the app isn't signed in.
- `sign-in-status` says in the terminal who is signed in.
- `sign-in-start` prints an address to open and asks for the code.
- `sign-in-reply` answers with Claude once signed in.

## How to get to it (user POV)

- Open the app before signing in, and come back to the page after.
- Send a message before signing in.
- Run `podman compose exec app claude-login` in the app's folder, or `claude-login status` in place of `claude-login`.

## Driving it with verify.mjs

Preconditions:

- The instance was started with `$V up --model claude`. If another one is up, run `$V down` first.
- A new Project is open. Run `$V project "Signed out"`.

- **On opening.** Run `$V open /`, `$V proof signed-out-on-opening` and `$V wait "podman compose exec app claude-login"`. The line at the top has the command to run, with `docker` in it under Docker.
- **Not signed in.** Run `$V send "Hello"`, `$V wait "Not answered. The app isn't signed in to Claude."` and `$V proof signed-out`. The message has the command to run, `Send again` and `Edit`.
- **Status.** Run `$V compose exec -T app claude-login status`. Prints `"loggedIn": false` and exits 1, which is right when signed out.
- **Start signing in.** Run `$V compose exec -T app timeout 6 claude-login`. Prints an address at `claude.ai` and `Paste code here`, then exits 1 when the time is up.
- **A real reply.** Only the developer can do this, with their own account. Report `sign-in-reply`, and the line at the top going away, as not driven unless they sign this instance in. Then `$V send "Hello"` and `$V finished` show a reply, and `$V rows messages` gives its `model`.

## Gotchas

- Signing in needs a terminal that can be typed in, so an agent can't finish it. The developer runs `$V compose exec app claude-login` in one.
- `down` removes the instance's sign-in with its volumes. The developer's own sign-in is in the volume `socratic-tutor_claude`, which stays out of this.
- A script after a message does nothing here. Claude would read it as text.
- A real reply uses the developer's allowance.
