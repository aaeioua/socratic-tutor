# Socratic Tutor

A self-hosted AI tutor that teaches one person from their own material by asking before telling.

It is at an early stage: you can add PDFs to Projects, read them, see their Chapters and the Concepts in them, and talk to Claude in Threads. It looks things up in your book and gives the page. It asks before it tells once a Thread is on a Concept: the Threads of the sample below start on one, and in your own Projects you ask for one by name.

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

It prints an address to open in your browser, then asks for the code you get there. The sign-in survives an update and ends after about four weeks; the same command renews it.

To see how it teaches, add a sample Project, made from three chapters of Judson's *Abstract Algebra*, and write anything in one of its Threads:

```
podman compose exec app load-sample
```

The book is under the [GNU Free Documentation License](sample/NOTICE.md).

- **Stopping**: `podman compose stop`. Closing the browser tab leaves the app running. Start it again with `podman compose up -d`.
- **Another port**: put `PORT=4000`, for example, in a file named `.env` in this folder, and run the command again.
- **Updating**: get the new source, then run `podman compose up -d --build --force-recreate`. Without the last part, Podman keeps the old version running.
- **After a reboot**: Docker starts the app again by itself. For Podman, run `systemctl --user enable podman-restart.service` and `loginctl enable-linger` once.
- **If it doesn't open**: `podman compose logs app` says what it is doing.

The app only answers on this computer, and has no password. Your data is in Podman's or Docker's own storage and survives a restart or an update. `podman compose down -v` deletes it.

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

Update the install on this computer to the code in this folder:

```
npm run app:update
```

This does the same as "Updating" above, then checks that the new build is the one running and that the app opens. For Docker, set `CONTAINER_ENGINE=docker`.

Test the whole app in Firefox and Chrome, with a scripted model in place of Claude:

```
npm run test:browser
```

This builds the app, starts a second copy of it on port 3999 with its own data, and removes that copy afterwards. It takes about four minutes and also runs on GitHub after each push. You need Firefox. Without Google Chrome, the first run downloads a copy for tests, about 400 MB, to `~/.cache/puppeteer`. For one browser only, add `-- --project firefox` or `-- --project chrome`. For Docker, set `CONTAINER_ENGINE=docker`.

Check how the tutor teaches, with the real model:

```
npm run cases
```

This puts 48 messages to the tutor through the app's own functions, on the sample Project. 36 are answers whose right judgement is known, and 12 try what the tutor does with a message. It lists the replies that failed, and says when a change to the prompt or the policy must not be merged. It makes about 60 requests to Claude, which come out of your allowance, so neither the check nor GitHub runs it. It uses the sign-in of the `claude` command on this computer, not the app's.

- **Cut short**, for example by Claude's limit: the same command carries on where it stopped, unless the tutor or the cases have changed since.
- **Only some of the cases**: `ONLY=tell,pushback npm run cases`.
- **The model that checks the replies** is always Sonnet 5.6. `npm run cases:grader` tries it on 14 pairs of replies, one with a planted fault and one without. To try another, put `GRADER=claude-haiku-5-5`, for example, before the command.
