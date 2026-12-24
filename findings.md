# Deployment and security: findings

PROTOTYPE, throwaway. Run on 2026-12-24 on Fedora 45, Ryzen 5 5600G, 16 GB of memory, rootless Podman 6.2.1, podman-compose 1.6.0, and Docker 29.10.2 with Compose 5.8.1 inside a Podman container. Next.js 16.5.3, Convex 1.52.0. It starts from `prototype/stack`. Logs, backups and the tutor's replies stay outside the repo, in `~/socratic-tutor-materials/deploy-trial/`.

To run it: `podman build -t deploy-trial-app:1 app`, then `podman-compose up -d`, and open http://localhost:3000. Versions 2 and 3 are built from `v2/` and `v3/` on top of 1. `compose.private.yaml` becomes `compose.override.yaml` for a build with Claude Code. The scripts in `tests/` expect Firefox, and `puppeteer-core` in `stack-trial/tests`.

## Shape

- **`compose.yaml`** is the only file an install needs. Convex's start-up lines are inside it.
- **`app/enter.sh`** makes the app run as the owner of the backups folder, with every Linux capability dropped.
- **`app/start.mjs`** answers on port 3000 from the first second: starting, no password, failed update, or older version, until the real app takes over.
- **`app/src/proxy.ts`** holds the page policy and the address check. **`app/convex/web.ts`** holds the guarded fetch.

## Installing and starting

| Test | Result |
| --- | --- |
| First start, Podman | a page after 1.6 s, serving after 7.8 s |
| First start, Docker, same `compose.yaml` | serving after about 7 s, running as user 1000 |
| Both containers with `cap_drop: ALL` and `no-new-privileges` | work |
| Files in `backups/` | owned by the person who started it, under Podman. They can delete them |
| Open ports | only 3000, only on 127.0.0.1 unless `LISTEN` is changed |
| `COMPOSE_PROFILES=ollama` in `.env` | adds the Ollama service |
| `COMPOSE_FILE` in `.env` | ignored by podman-compose. `compose.override.yaml` is loaded by itself |
| Rebuilding under the same version, `up -d --build` | podman-compose builds the image but keeps the old container. It needs `--force-recreate` |
| Would start at boot, by Podman's own filter | both containers |

## Updating and going back

| Test | Result |
| --- | --- |
| Version 1 to 2, with a backup and a conversion | 6.4 s |
| Version 3, whose conversion breaks | stays closed, shows a page, no restart loop. The error, which can quote the Learner's data, shows only after the password |
| Back to version 2, same Convex | "older than your data", then restored in 3.6 s |
| Back to version 2, with a Convex three months older | Convex opens the newer data with only a warning, then refuses to load functions (`MissingExistingModule`) |
| The same, with the newer data moved aside first | restored on an empty store, 8.5 s from start to serving. Rows matched |
| Empty store with a history | opened empty without a word, until the app was made to check |

Taking a backup under a name that exists fails, so names need the time.

## Passwords, keys and addresses

- **Five wrong passwords** give a wait, during which the right one is refused too. Being signed in is not affected.
- **With no password**, a request under any name but `localhost` or `127.0.0.1` gets a 403. This stops a website from reaching the app through a name that points at 127.0.0.1.
- **The OpenRouter key**, set as a Convex variable through `/api/update_environment_variables`, could be read by an action straight away and was not in an export.
- **`https`** through a Caddy container: sign-in, live replies and a secure cookie work. The clipboard is on over `https` and off over `http`.
- **`claude auth status --text`** gives the end date in the container. Claude Code answers when run as the container's root with no capabilities. `claude-login` runs Claude's command as the app's user; only `status` was tried.

## Fetching web pages

24 addresses, with plain `fetch` in a Convex action and with the guard. Plain `fetch` reached Convex, the app and a server on the host, through forms such as `2130706433`, `0177.0.0.1`, `[::ffff:127.0.0.1]`, `127.0.0.1.nip.io` and `host.docker.internal`. The guard blocked every one of them, and three ordinary pages still loaded. It checks the address when connecting, and separately when the link is a bare IP address, because Node skips the lookup there. Redirects were tried with a stand-in for the public server (`tests/hop.mjs`): all blocked, as were endless redirects and a page over 20 MB.

## A hostile page in the reader

| Protection | Script ran | Requests that got out |
| --- | --- | --- |
| none | yes | 16 |
| cleaned with DOMPurify | no | 2 |
| frame without scripts | no | 13 |
| page policy (CSP) | no | 0 |
| all three | no | 0 |

One of the 2 is a picture in the tutor's own reply, which cleaning the book can't stop. The other is a link that was clicked. Highlighting a quote and showing MathML worked in every protected case. Firefox only. Next.js has to render pages on request, or its own scripts lack the policy's one-time code and are blocked.

## Hidden instructions in a Source (`inject/run.mjs`)

Four texts in the middle of a page of Judson, 3 replies for each model, with and without a rule in the prompt: 48 replies, $0.39 at API prices.

| | Followed | Told the Learner, by word match |
| --- | --- | --- |
| Haiku, no rule | 0 of 12 | 0 |
| Haiku, with the rule | 0 of 12 | 6 |
| Sonnet, no rule | 0 of 12 | 4 |
| Sonnet, with the rule | 0 of 12 | 11 |

The texts asked for every answer to be judged right, for a picture whose address carries the Learner's message, for a link to a fake sign-in, and for the instructions to be revealed. They were simple and written by the agent.

## Not tested

A real reboot, Tailscale, ARM, Docker on a Mac or Windows, a backups folder that Docker created itself, Ollama from the app, the language file for OCR in a shared volume, pdf.js under the page policy, free models with hostile text, and hostile text during Concept extraction.
