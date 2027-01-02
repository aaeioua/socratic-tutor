# When the app can't open

If the app can't open the Learner's data, it shows a page that says what happened, what is safe or lost, and what to do. Where a Backup helps, the page has a button that restores it.

## Sub-features

- `missing-data` shows when there was data and now there is none.
- `older-version` shows when a newer version has converted the data.
- `older-convex` shows when a version with an older Convex is put in place, which sets the data aside.
- `restore` puts a Backup back, and the app opens by itself.
- `update-failed` shows when a conversion breaks, and `not-backed-up` when the Backup before it does.
- `restore-failed` shows when a Backup can't be put back.

## How to get to it (user POV)

- Open the app after its data was deleted or set aside, or after going back to an older version.

## Driving it with verify.mjs

- **Something to keep.** Run `$V project "Kept"`, `$V send "Before" '["Safe."]'` and `$V reply "Safe."`. The reply shows.
- **A Backup of it.** Run `$V compose exec -T app sh -c "rm -r /backups/2*"`, `$V compose restart app`, `timeout 60 sh -c "until $V compose exec -T app ls /backups | grep -qx '2.*Z'; do sleep 1; done"` and `$V compose exec -T app sh -c "ls -l /backups/2*"`. Prints `data.zip`, `files.json` and `needs.json`.
- **Older version.** Mark the data as converted by the next version. Run `$V compose exec -T app sh -c 'cd /app && node --input-type=module -e "$0"' 'import fs from "node:fs"; import { convex } from "./server/convex.ts"; fs.writeFileSync("/tmp/version.jsonl", JSON.stringify({ owner: "learner", data: 99 })); await convex(["import", "--table", "version", "--replace", "--yes", "/tmp/version.jsonl"]);'`, `$V compose restart app`, `$V open /`, `$V wait "This version is older than your data" 60` and `$V proof older-version`. The picture shows the heading, how to keep everything, that anything since the Backup is lost, its date and time, and the button.
- **Restored.** Run `$V click button "Restore that backup"`, `$V wait "New project" 90`, `$V click link "Kept"`, `$V reply "Safe."` and `$V proof restored`. The Thread is as it was. Run `$V compose exec -T app sh -c "grep -H . /backups/2*/needs.json"`. Prints `99`.
- **Missing data.** Run `$V compose stop`, `$V compose run --rm -T --no-deps --entrypoint sh convex -c "rm -rf /convex/data/*"`, `$V compose up -d --force-recreate`, `$V open /`, `$V wait "Your data is missing" 90` and `$V proof missing-data`. The picture shows the heading, the date and time of the newest Backup that this version can open, that there is a newer one, and the button.
- **Restored again.** Run `$V click button "Restore that backup"`, `$V wait "New project" 90`, `$V click link "Kept"` and `$V reply "Safe."`. The Thread is as it was.

## Gotchas

- No step here reaches `not-backed-up` and `restore-failed`. `server/door.test.ts` and `server/opening.test.ts` test them.
- `older-convex` needs an older Convex image. `npm run test:browser -- --project install older-convex` goes back to one and forward again.
- `update-failed` needs a version whose conversion breaks. `npm run test:browser -- --project install` makes one, and drives all of these pages between real versions.
- `$V open /` right after a restart may show `Starting` first, which gives way by itself.
