# Prototypes

Throwaway trials that settle design tickets. Scripts and findings go on a branch. Outputs stay outside the repo, because most of them quote copyrighted books.

## Where things are

- **Findings and scripts**: one `prototype/<name>` branch per trial, never merged. Read one with `git show prototype/<name>:findings.md`.
- **Working folders**: `~/socratic-tutor-materials/<name>-trial/`, with the full outputs.
- **Books**: `~/socratic-tutor-materials/textbooks/`. Judson, in `judson-open/`, is the only openly licensed one, so it is the only book to send to a free model or put on a branch.
- **Hungerford chapter 8 as Markdown**: `~/socratic-tutor-materials/parsed/hungerford-ch8/`, one file per PDF page.
- **Running stack**: `prototype/stack` has a Compose file and a small app with Next.js, Convex, sign-in, streaming, upload and parsing already joined. Start from it when a trial needs the real parts.
- **Installing and updating**: `prototype/deploy` has the Compose file to ship, the start-up and failed-update pages, the page policy, and the guarded fetch for web pages. It builds on `prototype/stack`. Under Podman, add `--force-recreate` after rebuilding an image, or the old container keeps running.
- **Search questions**: `prototype/search` has 40 Learner-style questions with the pages that answer them in Hungerford and Judson, and a script that loads both books into a scratch Convex.
- **EPUB, web pages and OCR**: `prototype/source-processing` has a reader for each and the request that finds a book's chapters. The test files are in `processing-trial/`.
- **Judging cases**: `prototype/checking` has 36 answers with known judgements and 14 pairs of tutor replies, one with a planted fault and one sound, with scripts that run both.
- **Handwriting**: `prototype/photo-answers` reads pictures of handwritten algebra. The pictures are in `photo-trial/`, from ScratchMath, which is licensed for non-commercial use only, so don't put them on a branch.
- **A year of made-up data**: `prototype/data-model` has draft tables for the whole app and a script that fills them with two books, 5,000 results and 10,000 messages, plus the backup, restore and conversion steps.
- **Every screen**: `prototype/screens` has the screens around the Thread and `prototype/main-screen` the Thread, book and Concepts, each as one HTML file at desktop and phone width.
- **OpenRouter key**: `OPENROUTER_API_KEY` in `~/.config/socratic-tutor/openrouter.env`, with no credit bought.

## Calling a model

Start from a copy of one of these. Both call Claude Pro through Claude Code, or a free OpenRouter model, and both run Claude in an empty folder named `empty/` that you create beside the script.

- **Python, one request at a time**: `call()` in `prototype/concept-map:lib.py`.
- **Node, with streaming and Thread history**: `ask()` in `prototype/tutor-turn:model.mjs`. When it resumes a session, the reported cost is the running total, not the cost of that turn.

Claude Pro's five-hour limit is shared with the session running the trial, and grading whole pages on Sonnet reached it. Save after every request, let Haiku do the first pass, and send Sonnet only what matters.

Free models, as of 2027-01-01: the cap is 50 requests a day, reset at midnight UTC. Requests refused at once don't count towards it, but ones that time out seem to. `GET /api/v1/key` says how many are left. Particle-1, Nemotron 3 Ultra and Nemotron 3.5 Super VL answer a tutoring request in 5 to 15 seconds and a Chapter in one to three minutes, and refuse a ban on training. GLM 5.3 and Flint v1.1 accept one, but are slower. Any of them may return HTTP 429 or 503 for an hour. Run them in the background, one process per model with a time limit, and finish the rest of the ticket without waiting. If it doesn't matter which one answers, send `models` with up to three free names instead of `model`, and OpenRouter tries the next when one is busy.

Ollama: `docker.io/ollama/ollama` is already downloaded. Always send `"truncate": false` and set `num_ctx`, or it silently cuts long prompts and answers anyway.

## Showing a page to the developer

- Hand over one self-contained HTML file, with its scripts, data and images inlined. A viewer that loaded files from beside it opened blank for the developer. `prototype/parser-trial:bundle.py` is an example of inlining.
- Firefox is the only browser installed. The browser tests keep a copy of Chrome in `~/.cache/puppeteer/`. For one screenshot:

  ```
  firefox --headless --no-remote --profile <empty dir> --window-size 1400,900 --screenshot out.png file:///path/page.html
  ```

- To click through a page or test several widths, use `puppeteer-core` with `launch({browser: 'firefox', executablePath: '/usr/bin/firefox', headless: true})`.

## Saving a trial

```
git worktree add --orphan -b prototype/<name> <scratch dir>
# copy in the scripts and findings.md, then commit there
git worktree remove <scratch dir>
```

`findings.md` opens with "PROTOTYPE, throwaway", the date, and what was left outside the repo. Before committing, check that the branch holds no keys and no text from a copyrighted book. End the ticket's answer with the `git show` command for the findings.
