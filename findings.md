# Data model, backup and upgrades: findings

PROTOTYPE, throwaway. Run on 2026-12-24 on Fedora 45, Ryzen 5 5600G, 16 GB of memory, rootless Podman. Convex 1.52.0 (image `26984c6a`), LiteParse 2.26.0, Node 22 on the host. The books, zips and logs stay outside the repo, in `~/socratic-tutor-materials/data-trial/`.

**The data**: 17 indexes over 15 tables, two books (Hungerford 67 MB, Judson 2 MB; 978 pages, 2,940 passages), 130 Concepts, 5,000 results, 200 Threads of 50 messages, 8,000 cost records. Everything except the books is made up, and the messages repeat one sentence.

To run it: `npm install` in `app/`, then `node t1.mjs`, `seed.mjs`, `exp.mjs`, `rep.mjs`. `tb2.mjs`, `tc.mjs` and `td2.mjs` are the restores, and need a second install from `setup.mjs <name> <port> [1]`. `v2/` is a later version with two new required fields, and `v2wide/` is the same with Convex's table check off. Link `app/node_modules` into both.

## Export

| | Time | Size |
| --- | --- | --- |
| Data only | 2.5 s | 4.5 MB |
| With the books (`--include-file-storage`) | 3.4 to 3.8 s | 71 MB |

- **The data size is too low for real use.** The messages shrank by 96%, which real text won't. At a more usual ratio, about 10 MB (estimate).
- **Convex keeps a copy of every export in its own volume**, marked to expire after 14 days. With the books, each one added 67 MB. `POST /api/export/delete/{id}` returned 200 and set the expiry to now, but the file was still there about a minute later.
- **Environment variables and scheduled functions aren't exported**, says Convex's documentation.

## Restore, with `convex import --replace-all`

| Case | Result |
| --- | --- |
| Full export into another install | 16 s. Files and a search matched. The count comparison in this run was faulty and wasn't repeated |
| Data-only zip with the books put back into it | 15 s. Counts, files (by ID and SHA-256) and a search matched |
| The same, with the file list written by our own query, into a fresh install | 16 s. Counts and files matched |
| Data-only zip over an install that has the books | 14 s. The books stay and still match |
| Data from version 1 into version 2's tables | refused at the first record that doesn't fit, nothing changed |
| The same, with `schemaValidation: false` | 15 s |

- The volume grew by about 70 MB for each data-only restore and about 200 MB for each one with books. Whether Convex frees this later wasn't checked.
- `_storage/documents.jsonl` needs only `_id`, `_creationTime`, `sha256`, `size` and `contentType`.

## Upgrade

1. Load version 2 with the table check off: 1 s.
2. Convert 10,000 messages, 500 at a time, saving the position with each batch: 21 batches. Convex was killed after 7 and carried on from there, 5 s in all.
3. Load version 2 with the check on: 2.5 s. Before step 2, Convex refused this.

## Recomputing from the log

| | Time |
| --- | --- |
| One Concept, 44 results | 7 to 8 ms, 71 ms the first time |
| Whole Project, 5,000 results, 130 Concepts | 195 to 241 ms |
| Fitting on 4,411 results, 50 rounds | 235 ms |

Times are from outside, including the request. The replay is simplified: no corrections, merges or refits. Fitting ran on random results, so its values mean nothing. It read whole log entries, about 730 bytes each, so Convex's 16 MiB limit for one query would be reached at about 22,000.

## First load of the tables

Loading the functions into an empty install took 3 to 4 s in four of seven runs and 32, 50 and 52 s in the other three, waiting for indexes on empty tables. The cause wasn't found. `prototype/stack` had two indexes and didn't show this.

## Not tested

Doing any of this from the app's container, Docker, restoring into a different version of Convex, a real year of text, and many books.
