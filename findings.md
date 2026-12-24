# Running the self-hosted stack end to end: findings

PROTOTYPE, throwaway. Run on 2026-12-24 on Fedora 45, Ryzen 5 5600G, 16 GB of memory, rootless Podman 6.2.1 and podman-compose 1.6.0. Next.js 16.5.3, Convex 1.52.0 (image `26984c6a`, built 2026-12-21), LiteParse 2.26.0, Agent SDK 0.3.358. Logs, screenshots and the books stay outside the repo, in `~/socratic-tutor-materials/stack-trial/`.

To run it: copy `env.example` to `.env`, then `podman-compose up -d` and open port 3000. `tests/` needs Firefox and `npm install`; set `LAN` to the machine's own address, such as `http://192.168.x.x:3000`, for `idle.mjs`. `signin.mjs`, `up.sh` and part of `restart.mjs`'s output were made while the app still passed every Convex path on; the final version passes only the live connection.

## Shape

- **Two containers, one published port.** Only the app's port 3000 is open. Convex's 3210 and the app's internal 3001 can't be reached from the network.
- **`compose.yaml`**: Convex's entrypoint is wrapped to write an admin key into a volume the app mounts read-only.
- **`app/start.mjs`**: on every start it makes the app's secrets once, waits for Convex, sets Convex's variables, loads the functions, then serves.
- **`app/bridge.mjs`**: the internal address that runs Claude Code. It needs a shared secret.
- **`app/next.config.mjs`**: passes the page's live connection on to Convex.
- **`app/convex/thread.ts`**: sending, saving and recovering a reply.

## Results

| Test | Result |
| --- | --- |
| First start, images already built | serving in about 10 s, no manual step |
| Building the app image | 45 s |
| New app version with a schema change | serving in 3 s, data kept |
| Convex image from 2026-09-24 to 2026-12-21, over existing data | 7 s, four migrations ran by themselves, all messages kept |
| App version whose schema doesn't fit the data | Convex refuses it and changes nothing. The app doesn't serve. The previous version starts again |
| First start with no internet | fails after more than 40 s: Convex installs LiteParse from npm |
| Later start with npm blocked | works |
| Convex restarted or killed mid-reply | the text so far reappears, and a retry finishes the reply 22 s after the restart |
| App killed mid-reply | retried and finished 27 s after the message was sent |
| Page closed mid-reply | the reply carries on, and a new page shows it |
| Token the app signs (ES256) | accepted. A tampered one gets a 401. No key server needed, the public key is passed as a data address |
| Page left quiet for 50 s | the live connection stays open |
| Claude Pro through Convex | first text in 1.5 to 1.8 s, whole reply in under 5 s |
| Claude login after `down`, a new image and `up` | still signed in |

## Replies

| Saved every | Updates | Median gap | Longest gap |
| --- | --- | --- | --- |
| 100 ms, scripted | 83 | 119 ms | 303 ms |
| 50 ms, scripted | 140 | 58 ms | 169 ms |
| 50 ms, Claude Pro | 29 | 74 ms | 259 ms |

The Learner tried it on their phone with Claude Pro at 50 ms: it loads and is smooth enough.

## Parsing in a Convex Node action

| | Time | Node's peak memory |
| --- | --- | --- |
| Judson, 357 pages, 2 MB | 2.9 s | 363 MB |
| Hungerford, 621 pages, 67 MB | 6 to 9 s | 755 to 950 MB |
| Hungerford three times at once | 15.7 s | 1.4 GB |

These times include fetching the file and saving every page. OCR was off, because the scan has a text layer. A reply streamed beside the parse without slowing. Repeated parses don't add up. Convex keeps the memory afterwards until it restarts. The documented 512 MB limit isn't applied to LiteParse's memory. A Node action may run for 25 minutes by default (`NODE_ACTION_USER_TIMEOUT_SECS`).

## What broke, and the fix

- **Uploads over 10 MB** fail through Next.js's proxy with a 500 or a hang. Fix: `app/src/app/upload/route.ts` streams the file to Convex, 67 MB in 0.3 s. Raising `proxyClientMaxBodySize` also works.
- **Convex's own upload and file addresses** use one fixed origin, which would point a phone at itself. The page and the app use their own paths instead. `CONVEX_CLOUD_ORIGIN` stays internal, because Node actions call back to it.
- **Being signed out of Claude** was retried three times over 24 s with nothing shown. Errors that a retry can't fix should be saved and shown at once.
- **The app image** was 1.79 GB. Dropping duplicate builds for another Linux gave 1.28 GB, or 0.93 GB without Claude Code. Convex's is 0.59 GB.
- **Convex calls home** unless `DISABLE_BEACON` is set.

## Worth knowing

- Over plain `http` on a home network, browsers switch off the clipboard, `crypto.randomUUID` and `crypto.subtle`.
- Convex logs that `fetch` from its functions is unrestricted, so web Sources need their own address checks, or `--convex-http-proxy`.
- Claude Code reported that the login expires on 2027-01-21, four weeks on. Whether it renews itself isn't known.
- `restart: unless-stopped` brings containers back after a crash. After a reboot, rootless Podman also needs `podman-restart.service` and lingering, both off here.

## Not tested

Docker, a reboot, HTTPS, OCR of a scan with no text layer inside Convex, Ollama, and ARM machines.
