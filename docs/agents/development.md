# Working on the code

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

A change to the version of Convex in `compose.yaml` raises `x-convex-number` there by one, in the same release. That also holds for a change to an earlier version of Convex. An older Convex can't use data that a newer one has opened, so the number tells it to set such data aside, and tells the app which Backups it can open. Raise it once per release, never lower it, and don't raise it for anything else. Then set the image in `tests/install/older-convex.test.ts` to the version that you replaced, and run that test.

## Licences

The image has a file with the licences of everything in it. The build writes it from the packages that are really there, and fails for one without a licence, without the text of it, or with a licence that isn't in `notices/accepted.ts`.

- **A text is missing, something isn't listed, or a package is listed with another version**: run `npm run notices`, which finds the texts on the network and writes them to `notices/within.json`. It needs Git and Cargo, and takes about a minute. If a package leaves out more than its source maps show, add that in `scripts/notices.ts`.
- **A licence isn't accepted**: read it. If it asks for no more than its text and a notice, add it to the list. If it asks for more, do that, say so in `notices/about.txt`, and accept it for that one package. If that can't be done, the package can't be used.
- **A file that isn't from a package**, such as a font or copied code: add it to `notices/files.txt`.

What only builds or tests the app is a `devDependency`, and isn't in the image. Tailwind is a `dependency`, because its styles are.

## The app and its tests

Update the install on this computer to the code in this folder:

```
npm run app:update
```

This rebuilds and restarts the app with Compose, then checks that the new build is the one running and that the app opens. For Docker, set `CONTAINER_ENGINE=docker`.

There are two builds. `compose.yaml` alone names the published one, which has no Claude Code. With `compose.override.yaml` beside it, which Compose reads by itself, you get a private build, made from this folder with Claude Code inside. To make the published one from this folder, leave the argument `CLAUDE_CODE` out: `podman build .`

The version of the app stands in `package.json`. The image in `compose.yaml` has the same one, and the check fails if it doesn't. The whole number that the start-up pages call the data version is something else: it counts the conversions.

Test the whole app in Firefox and Chrome, with a scripted model in place of Claude:

```
npm run test:browser
```

This builds the app, starts a second copy of it with its own data, and removes that copy afterwards. It also makes a Backup, restores its download into an empty third copy and then a Backup from the folder there, and takes a fourth through an update, a broken one, going back and missing data. A fifth stays empty for the first run, and a sixth goes back to an older Convex and forward again. A seventh is the published build, and gets a Backup from a private one. All others are private builds: give a copy `build: "published"` to have it run the other. Each copy gets a free port, so separate checkouts can run the tests at the same time, but one checkout only once at a time. All of it takes about ten minutes. GitHub runs it after each push, in several parts at the same time, so here the files that cover your change are enough: `npm run test:browser -- --project firefox --project chrome tests/browser/thread.test.ts`. You need Firefox. Without Google Chrome, the first run downloads a copy for tests, about 400 MB, to `~/.cache/puppeteer`. For one browser only, add `-- --project firefox` or `-- --project chrome`, and for Backups and updates alone `-- --project install`. For Docker, set `CONTAINER_ENGINE=docker`.

To run the install tests on a published build that is made already, name it: `READY_IMAGE=localhost/socratic-tutor:ready npm run test:browser -- --project install`. The scripted model is then put into that image, which is neither made again nor removed. Only the private build that `published.test.ts` compares it with is made from this folder.

## Publishing

`.github/workflows/images.yml` makes the published build for Intel/AMD and ARM, tests each on a computer of its kind, and tries the publishing with two small images and a registry that is thrown away. It runs when something changes that goes into the image or tests it, or by hand with `gh workflow run images.yml --ref BRANCH`. Neither publishes anything.

Pushing a tag such as `v0.1.0` publishes, and can't be undone. So do it only when the developer says so. From then on the images count as public: GitHub's own pages disagree on whether a new package starts as private. The tag must have the version in `package.json` and `compose.yaml`. Once all tests have passed, the images that were tested get that version, and a draft of the release waits on GitHub with `compose.yaml`. A version that is there already is never changed. If the publishing itself fails, run that job again within three days, while GitHub still has the images.

## How it teaches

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
