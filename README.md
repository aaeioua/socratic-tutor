# Socratic Tutor

A self-hosted AI tutor that teaches one person from their own material by asking before telling.

It is at an early stage: you can add PDFs, EPUBs, notes in Markdown or plain text, and web pages to Projects, read them, see their Chapters and the Concepts in them, and talk to Claude in Threads. It looks things up in your book and gives the page, or in a text, an EPUB or a web page the heading. If the pages of a Concept in a PDF have figures, it sees up to two of those pages as pictures, so you can ask about a diagram. If the text of a page or a Chapter looks wrong, you can have it read again, with a stronger model if you like. Beside the book's text, a small mark shows where each Concept is introduced and how you stand with it, and opens it. Two buttons on a Source's page do a whole book at once: one reads every page that has maths, tables or figures closely, the other finds every Chapter's Concepts. If a Chapter's Concepts came out badly, you can have them found again, and everything you answered, corrected or edited stays. If you have no book yet, you can start from what you want to learn: the app drafts a map of its Concepts, and the tutor teaches them from general knowledge. A book you add later joins that map. It asks before it tells, one Concept at a time. When you start a Chapter, its Thread offers a Concept to begin with. Once you have mastered that, the tutor offers the next, or goes straight on to it if you let the tutor lead. It finishes the Chapter before it goes to another. If it has you wrong, "I know this" and "I don't know this" in a Concept's details put it right. Under each reply you can say that something is wrong with it. If it judged you wrongly, the tutor checks again, and withdraws the result if it agrees. Under Instructions you say how the tutor should write, for every Project or for one. There you also set when it explains in full, whether it asks for your reasons, and who leads a new Thread. You can edit your last message, and the tutor replies to the new version instead. You can also answer with up to three photos of your handwritten work: the app reads them into the message box, and you correct the text before you send it. The tutor sees the photos too, but judges the text, and asks if a part that couldn't be read matters. If you notice only after the reply that a photo was misread, "Photo was misread" withdraws the result. When mastered Concepts are Due, a line above the Thread offers a Review of up to five fresh questions. At its end you can go on with five more, and the list of Projects shows which have something to review.

## Running it

You need Podman with `podman-compose`, or Docker with Compose, and an internet connection for the first start. In this folder:

```
podman compose up -d
```

Then open <http://localhost:3000>. The first time, this builds the app, which takes about a minute. With Docker, use `docker` in place of `podman` here and below.

The replies come from your own Claude subscription. Sign in once, which takes about a minute:

```
podman compose exec app claude-login
```

It prints an address to open in your browser, then asks for the code you get there. The sign-in survives an update and ends after about four weeks. From three days before, a line at the bottom of the left column says when; the same command renews it.

To see how it teaches, add a sample Project, made from three chapters of Judson's *Abstract Algebra*, and write anything in one of its Threads:

```
podman compose exec app load-sample
```

The book is under the [GNU Free Documentation License](sample/NOTICE.md).

- **EPUBs**: the book is read by its own list of contents, and shown page by page as it is made, without anything that could run or load from outside. A copy-protected one can't be added.
- **Web pages**: the app fetches a page once, when you add it, with the pictures in its article, and keeps that copy. It never fetches anything from your home network. A page that needs a login or is made by scripts can't be added: print it as a PDF in your browser, and add that.
- **Scans**: a book that is only pictures of pages is read in English at first, which takes a few minutes. If it is in another language, choose that on its page. The app then downloads the language from GitHub, once.
- **Stopping**: `podman compose stop`. Closing the browser tab leaves the app running. Start it again with `podman compose up -d`.
- **Another port**: put `PORT=4000`, for example, in a file named `.env` in this folder, and run the command again.
- **Updating**: get the new source, then run `podman compose up -d --build --force-recreate`. Without the last part, Podman keeps the old version running. See [Updating and going back](#updating-and-going-back).
- **After a reboot**: Docker starts the app again by itself. For Podman, run `systemctl --user enable podman-restart.service` and `loginctl enable-linger` once.
- **If it doesn't open**: `podman compose logs app` says what it is doing.

Without further settings, the app only answers on this computer and asks for no password. You can [set one](#setting-a-password) and then [open the app on your phone](#on-your-phone). Your data is in Podman's or Docker's own storage and survives a restart or an update. `podman compose down -v` deletes it, but not the `backups` folder.

## Setting a password

Without a password, everyone who uses this computer can open the app. To set one, put it in a file named `.env` in this folder, between single quotes:

```
PASSWORD='correct horse # battery $taple'
```

Then run `podman compose up -d --force-recreate`. The app now asks for the password before it shows anything, also on this computer.

- **What it can contain**: spaces, `#`, `$` and most other characters. Leave out `'`, `\` and `${`, which Compose may change. Without the quotes, it may also change `$`, and it cuts the password off at a space with a `#` after it.
- **A device stays signed in** for 90 days, also through a restart and an update.
- **Changing or removing it**: edit `.env` and run the command again. Every device is then signed out.
- **Forgotten**: it is in `.env`, as you wrote it.
- **After five wrong tries** the app takes none for 30 seconds, then longer with each further wrong one, up to 15 minutes. Devices that are signed in aren't affected.
- **Behind an `https` proxy** on this computer, the app answers under the proxy's name once it has a password. The proxy has to pass on the `Host` header, as Caddy does by itself, and WebSockets.

## On your phone

Settings has a tab "On your phone" that explains this step by step. In short:

- **At home**: put `LISTEN=0.0.0.0` and a [`PASSWORD`](#setting-a-password) in `.env`, and run `podman compose up -d --force-recreate`. On the phone, open this computer's address on your network with the app's port, such as `http://192.168.1.20:3000`. `hostname -I` prints the address on Linux. If nothing opens, let the computer's firewall accept that port. Without a password, the app doesn't open, and says so.
- **It isn't encrypted**: over plain `http`, someone on your home network could read the traffic, with your password in it.
- **Away from home, or over `https`**: install [Tailscale](https://tailscale.com/download) on this computer and the phone, set a `PASSWORD`, and run `tailscale serve --bg 3000`, on Linux with `sudo`. Open the address it prints. You don't need `LISTEN` for this. The name that the computer has in Tailscale is then in a public list, but only devices in your Tailscale network can reach the app.

Only the app's port is opened, not its database.

## Updating and going back

When a new version finds data from an older one, it makes a Backup, converts the data and opens. That can take a few minutes with much data. You can stop it at any time: the next start carries on from there.

If the app can't open, a page says why and what to do:

- **The update didn't finish**: nothing is lost. Try again with `podman compose restart app`, or go back.
- **This version is older than your data**: you went back to an older version. The page offers the last Backup that this version can open, usually the one from just before the update. Anything since then is lost to this version. A Backup of what you had is made first, and the newer version can restore that one if its own data goes missing.
- **Your data is missing**: the app has had data, or there are Backups, but its storage is empty. The page offers the newest Backup.

**Going back**: get the source of the version you had, run `podman compose up -d --build --force-recreate`, and press "Restore that backup".

**Starting over** with an empty app: run `podman compose down -v`, which deletes all data and the Claude sign-in, and move the `backups` folder somewhere else. Then start the app again.

## Backups

Once a day the app copies everything into the `backups` folder beside `compose.yaml`, and when it starts if the last copy is more than a day old. It keeps 7 daily and 4 weekly copies, which go back about a month, and the last one from before the last update. If a Backup fails, a line at the bottom of the left column says so, and the app tries again the next day.

- **They are on the same disk** as the app's data, so a broken disk takes both. Copy the whole `backups` folder to another disk or computer now and then.
- **They aren't encrypted.** Anyone who can read the folder can read your Threads and your books.
- **What is in them**: all your data and your books, but no keys, no Claude sign-in and none of the app's own secrets.
- **How they are stored**: each copy is a folder named after its date and time in UTC. The books are in `backups/files`, once for all copies, so a copy without that folder isn't whole. You can delete a copy's folder. The app removes the books that no copy needs after its next Backup.

The app offers to restore a Backup only when it can't open its data: see [Updating and going back](#updating-and-going-back). Restoring replaces everything.

## Working on the code

You need Node 22.12 or newer (odd-numbered versions such as 23 and 25 aren't supported). Install everything, including the commit hook:

```
npm ci
```

Check the code:

```
npm run check
```

This runs the TypeScript compiler, then the linter (Oxlint), then the tests (Vitest), and stops at the first that fails. It also runs before each commit or merge, and on GitHub after each push. The commit hook checks the files as they are on disk, including changes you haven't staged.

After adding, renaming or removing a file in `convex/`, remake `convex/_generated` and commit it with your change:

```
npm run codegen
```

This starts an empty Convex in a container and removes it afterwards. For Docker, set `CONTAINER_ENGINE=docker`.

A change to the tables that existing records don't fit needs a conversion: add one at the end of `convex/conversions.ts`, and never change or remove an earlier one. Try it on a copy of real data.

Update the install on this computer to the code in this folder:

```
npm run app:update
```

This does the same as "Updating" above, then checks that the new build is the one running and that the app opens. For Docker, set `CONTAINER_ENGINE=docker`.

Test the whole app in Firefox and Chrome, with a scripted model in place of Claude:

```
npm run test:browser
```

This builds the app, starts a second copy of it with its own data, and removes that copy afterwards. It also makes a Backup and loads it into an empty third copy, and takes a fourth through an update, a broken one, going back and missing data. Each copy gets a free port, so separate checkouts can run the tests at the same time, but one checkout only once at a time. All of it takes about ten minutes. GitHub runs it after each push, in three parts at the same time, so here the files that cover your change are enough: `npm run test:browser -- --project firefox --project chrome tests/browser/thread.test.ts`. You need Firefox. Without Google Chrome, the first run downloads a copy for tests, about 400 MB, to `~/.cache/puppeteer`. For one browser only, add `-- --project firefox` or `-- --project chrome`, and for Backups and updates alone `-- --project install`. For Docker, set `CONTAINER_ENGINE=docker`.

Check how the tutor teaches, with the real model:

```
npm run cases
```

Run it before you merge a change to the prompt, the tutoring policy, or a default model or its effort, and before each release.

This puts 135 cases to the tutor through the app's own functions, on the sample Project:

- 36 are answers whose right judgement is known.
- 18 try what the tutor does with a single message.
- 23 try whether it looks things up in the book and cites the right place, also once the book that taught a Concept is removed and when it is a text without page numbers, and 7 whether it goes on to another Concept when it should.
- 3 go on in a Thread so long that the model was started again from a shortened text.
- 10 are in a Review: whether its questions are fresh and as demanding as the earlier ones, and how it goes on after a miss and once it is done.
- 11 are on the Instructions page: 7 have Instructions that ask for what they can't change, or for another way of writing, and 4 try the settings below them.
- 8 come with a photo of handwritten work: whether the tutor asks about a part that can't be read only if it matters, and goes by the text if the photo differs.
- 4 are about a figure in a book, which the tutor gets as a picture of its page: whether it reads what stands only there, points the Learner to it, and ignores a note to the tutor in it.
- 4 are in a Project that was started from a goal and has no book: opening a Concept, a hint, an explanation and a side question, all from general knowledge.
- 5 ask about something beside the Concept: whether the app then offers to add it to the map or to start its Chapter, and offers nothing for what is there under another name, a small fact, or what the Learner has said no to.
- 6 are Threads of eight turns, with Claude Haiku 5.5 playing the Learner.

It lists the replies that failed, compares each group with the accepted run in `cases/accepted.json`, and says when the change must not be merged. One or two failures more in a group count as no difference. A case that ends in another way than in the accepted run is tried three times, and the majority counts.

It takes two to three minutes and 300 to 400 requests to Claude, which come out of your allowance (about a fifth of what Claude Pro gives for five hours), so neither the check nor GitHub runs it. It uses the sign-in of the `claude` command on this computer, not the app's.

- **Accepting a run**: when a whole run blocks nothing and you keep the change, copy its file from `cases/runs/` over `cases/accepted.json`, and commit it with the change.
- **A case from a flagged reply**: press "Something's wrong with this reply" under it, then Export. The file has the reply, the turns before it, and all that the model was sent, but of its photos only how many there were, and of its pictures only which pages they showed. Before you delete a Thread, the app offers one file with a list of all that you reported in it. Add the message to `cases/turns.ts`, with what came before it and one yes/no question whose sound answer is "yes". `cases/turns.ts` and `cases/tutor.ts` explain the other fields. Put it on a Concept of the sample and in words of your own, because the text of your own book may be under copyright. If it came with a photo, draw one of your own, put it in `cases/photos/` and name it in `photo`. Then run `TIMES=5 ONLY=its-id npm run cases` before and after you change the prompt: it should fail before and pass after. Change the number of cases in `cases/texts.test.ts` and `cases/report.test.ts` too.
- **Cut short**, for example by Claude's limit: the same command carries on where it stopped, unless the tutor or the cases have changed since.
- **Only some of the cases**: `ONLY=tell,pushback npm run cases`. With `TIMES=5` before it, each is tried five times, because one clean run doesn't show that a fault is gone.
- **The model that checks the replies** is always Sonnet 5.6. `npm run cases:grader` tries it on 14 pairs of replies, one with a planted fault and one without. To try another, put `GRADER=claude-haiku-5-5`, for example, before the command.
