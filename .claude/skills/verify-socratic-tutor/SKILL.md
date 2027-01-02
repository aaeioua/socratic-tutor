---
name: verify-socratic-tutor
description: Verify Socratic Tutor in the real app - start a throwaway copy with a scripted model, drive its web page in Firefox as the Learner, and keep screenshots and database rows as proof. Use after a change to src/, convex/, server/ or a Compose file, to reproduce a bug in the running app, or when asked to run, drive or screenshot the app.
---

# Verify Socratic Tutor

`verify.mjs`, beside this file, builds the app from this checkout, starts it from its own Compose files and drives it in headless Firefox. Run it from the root of the checkout, and set `V` at the top of each shell command, because it doesn't last between them:

```
V=.claude/skills/verify-socratic-tutor/verify.mjs
$V up
$V doctor
$V run <feature>    # the steps in features/<feature>.md
$V down
```

Each checkout has one instance, with its own Compose project (`socratic-tutor-verify-<hash of the checkout's path>`), port, image, volumes and browser. Worktrees can each run one at the same time. If `up` says there is one already, another agent may be using it: read the last lines of `transcript.log` in the folder `doctor` prints, and take it down only if it is yours or abandoned.

The Compose project `socratic-tutor`, on port 3000, is the developer's own install, with their data and Claude sign-in. Drive only what `up` started. `npm run test:browser` is separate too: it starts copies of its own, on free ports. Worktrees can each run it at the same time, but one checkout only once at a time, because a run starts by removing what the last one left. It also runs in Chrome, which `verify.mjs` doesn't, and the developer uses Chromium.

For a change to `src/`, run the files in `tests/browser/` that cover what you changed, in both browsers:

```
npm run test:browser -- --project firefox --project chrome tests/browser/thread.test.ts
```

For a change to Backups, updates or how the app starts, run `npm run test:browser -- --project install`. Leave the whole suite to GitHub, which runs it on every pushed branch: here it takes about ten minutes, and tests time out when several checkouts run it. Before a merge to `main`, every GitHub job must be green on the branch's last commit. If it isn't pushed yet, ask the developer.

## Launch

You need `npm ci` done, Firefox at `/usr/bin/firefox`, and Podman with `podman-compose`. For Docker, put `CONTAINER_ENGINE=docker` before every command (not tried yet).

`$V up` ends with `ready: http://localhost:<port>`, once the functions are loaded, the browser is signed in and the first page shows. The database starts empty. Give it a timeout of five minutes. It takes 20 to 100 seconds: up to 60 for the build, then 5 to 55 for Convex, which sometimes backs off and tries again on an empty database.

For a Project whose Chapters are ready to be taught, run `$V compose exec -T app load-sample` once it is up.

- `$V up` puts the scripted model in place of `server/claude.ts`, and a stand-in in place of OpenRouter. Every feature but three uses this.
- `$V up --model claude` runs the real `server/claude.ts`, signed out. See [first-run](features/first-run.md), [sign-in-ends](features/sign-in-ends.md) and [claude-sign-in](features/claude-sign-in.md).

A change to the code needs `$V down` and `$V up` again. If `up` fails, read what it printed, run `$V compose logs`, then `$V down`.

## Doctor

`$V doctor` changes nothing and exits 1 if any check fails. Run it before the first drive and whenever something looks off. `FAIL the build matches the files on disk` means a file changed after `up`, so a proof would be of the old code.

## Run a feature's steps

`$V run replies` runs every step in [features/replies.md](features/replies.md) as written, and stops with the output at the first command or result that isn't as the file says. The page stays as it was then, so `look` shows what went wrong. At the end it lists the pictures to open, with what each must show: that part is yours to check. Several names run one after the other, and no name runs every feature that this instance can. That takes about ten minutes, so run it in the background.

When a change adds or alters what the Learner sees, change its file too. Then `run` it. [features/README.md](features/README.md) has the rules for writing one.

## Drive by hand

For what no file covers yet.

Names are accessible names, matched whole. Every command waits up to 10 or 15 seconds for what it needs, and exits 1 if that doesn't come, so chain them with `&&`.

| Command | What it does |
| --- | --- |
| `look` | Prints the address, the visible text, and every control with its role, name and state. Start here. |
| `open <path>` | Goes to an address, such as `/new`. `about:blank` closes the app's page. |
| `back` | Goes back, as the browser's or the phone's Back button does. |
| `click <role> <name>` | `click button "Try again"`, `click link "New thread"`, `click tab Concepts`. For a name that `look` prints with `\n`, give one of its lines: `click text "30 pp."` |
| `fill <name> <text>` | Replaces what is in a text box, as a paste does. |
| `pick <name> <option>` | Chooses in a list, by the start of what the option says: `pick "Explain in full" "After 1"`. |
| `project <name>` | Starts a Project from a small PDF with this name, waits until its Chapter is found, and opens it ready for a message. |
| `pdf <name> [kind] [pages]` | Makes a PDF and prints where it is. Kinds: `text`, `book` (with an outline: Preface, Groups, Rings, Answers, Index), `scan`, `formulas` (on every page), `large` (67 MB), `dense` (9,000 pieces of text on a page), `heavy` (pages that are fetched one by one), `pictures` (a scan without hidden text, which OCR reads), `german` (the same in German), and `password`, `protected`, `damaged`, `no-text` (a scan of empty pages) and `other`, which the app refuses. |
| `epub <name> [kind]` | Makes an EPUB and prints where it is. Kinds: `book` (two Chapters, with maths, a picture, a link from the first to the second, a script and an outside picture), and `protected` and `damaged`, which the app refuses. |
| `photo <name> [kind]` | Makes a large photo and prints where it is. Kinds: `upright`, `wide`, in which the scripted model reads nothing, and `square`, for which the request fails. |
| `notes <name> [kind]` | Makes a text and prints where it is. Kinds: `markdown` (two Chapters, with a heading, maths, a table, code, a script and an outside picture), `plain` (no headings), and `empty` and `not-text`, which the app refuses. |
| `choose <file>` | Picks a file, as the window behind `Choose a file` or `Add photos` does. Any PDF, EPUB, text or photo on this computer works. |
| `drop <file>...` | Drops files on the place for a file. |
| `press <keys>` | `press Enter`, `press Shift+Enter` |
| `send <text> [script]...` | Fills in the message, presses Send and waits until it is saved. |
| `turn <kind> <text> [question] [part]` | Prints the script of a reply on a Concept: how the message is judged, what the Learner sees, and the question it asks, with the number of the Part it tests (1 if not given). |
| `aside <text> <idea> [chapter]` | Prints the script of a reply that answers something beside the Concept, for which the app then offers to add the idea to the map, or to start this Chapter. |
| `find <lookup>` | Prints the script of what comes in place of a reply that first looks something up: `{"search": ["..."]}`, `{"pages": [125]}` or `{"concept": "..."}`. |
| `reply <text>` | Waits until the tutor's last reply is exactly this text. |
| `finished` | Waits until no reply is being written, however the last one ended. |
| `wait <text> [seconds]`, `gone <text> [seconds]` | Waits until the text is somewhere on the page, or nowhere on it. Give 60 seconds after stopping Convex, or for a long book. |
| `resize <width> <height>` | 1400 by 900 at first. |
| `later <days>` | Moves the open page's clock on, as if it had been left open. Loading a page puts it right again. The app's own clock stays. |
| `eval <expression>` | Prints a value from the page. For reading only. |
| `rows <table>` | Prints the last 100 rows of a table in `convex/schema.ts`, read by Convex's own tool. |
| `signin <days>` | Signs in with a made-up sign-in that ends in so many days, or ended if below 0. Needs `up --model claude` and an empty database. |
| `password [text]` | Starts the instance again with this password, or without one, and waits until it is open. `up` starts it without one, whatever `.env` says. |
| `listen [address]` | The same for `LISTEN`: `$V listen 0.0.0.0` opens the instance to the network, and `$V listen` closes it again. Without a password, the app doesn't open, and this waits for the page that says so. |
| `started` | Ends the [first run](features/first-run.md), as `Start learning` does. |
| `beside [address]` | Has the app take the Ollama at this address for the one that Compose runs beside it, and without an address, for none: `$V beside app:11434` gives it the stand-in. A restart ends it. |
| `compose <args>` | Runs Compose on this instance: `compose logs app`, `compose restart app`. `exec` needs `-T`. Read its output, because it can fail and still exit 0. |

### Scripting a reply

The second argument of `send` is a JSON list of steps for the scripted model: text to write, or a number of milliseconds to wait. Without it the reply is `Go on.` The steps that end a reply badly are in the `Step` type in `tests/fakeModel.ts`.

```
$V send "Teach me about groups" '["What do ",3000,"you know?"]' && $V reply "What do" && $V proof growing && $V reply "What do you know?"
```

A reply on a Concept begins with a hidden line that says how the message was judged, and may end with one that holds the question it asks. `turn` writes such a script: `$V send "Two." "$($V turn wrong 'Not so.' 'How many are there?')"`. If the tutor looks something up first, give `send` one script for each request: `$V send "Cosets?" "$($V find '{"search": ["cosets"]}')" "$($V turn asks_fact 'They are sets.')"`. A script without the hidden lines is a reply that forgot to judge: in a Thread on a Concept, the scripted model is then asked once more, and answers `other`.

For finding a book's Chapters, the scripted model sorts the outline by its titles after a second. Without an outline it says there is no contents list. For a started Chapter, it makes one Concept of each page after three seconds, each needing the one before it, and gives them two Parts a second later. If the map has Concepts already, the Chapter's first page matches the first of them, and what later Chapters were waiting for becomes its first new Concept.

For something that is added from a Thread, it writes a Concept of that name after two seconds, which needs the first on the map. For a name with "busy" in it, it fails every other time.

For "Not the same", it writes a Concept named after the first matched page, after three seconds.

For a picture of a page, it gives the same short text after two seconds, and refuses one that is wider than it is high, such as the second page of `formulas`. The model for tutoring reads that one too, and calls itself the stronger model in its text.

In an upright photo of the Learner's work, it reads the same two lines after a second, the second with a gap.

The script shows on the page as part of the Learner's message. So `wait` can find a reply's text there before the tutor has written a word: use `reply` for anything that is in the script.

## Evidence

`up` prints the evidence folder, `.scratch/verification/<start time, UTC>-<hash>/` in the main checkout. Git ignores it and `down` leaves it alone.

- `$V proof <name>` writes `<name>.png` and `<name>.txt` (what `look` prints). Open the picture; a page can have the right text and still look broken.
- `transcript.log` gets every command and how it went. `down` adds `containers.log`.

A proof holds when:

- It goes through the page as the Learner would. `eval` and `rows` only confirm.
- It shows the action and the state after it, not just the last screen.
- `rows` agrees with the page about anything saved.
- The scripted model stands in for `server/claude.ts` alone. A change to that file isn't proved by it.
- `run` passed for the feature, and you opened the pictures it listed. Report a step you couldn't drive with the command and what stopped it.

## Cleanup

`$V down` stops the browser and removes the containers, volumes, network and image that this checkout's `up` made. It also removes untagged builds of this app that are over an hour old, and nothing else. It also works after a failed `up`, and when there is nothing to remove. Run it when you finish and after every failed try.

## Features

[features/README.md](features/README.md) lists what the Learner can do, with one file for each feature.
