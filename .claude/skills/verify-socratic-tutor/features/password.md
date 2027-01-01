# Password

With `PASSWORD` in `.env`, the app asks for it before it shows anything. A device that has given it stays signed in for 90 days, until the password changes.

## Sub-features

- `password-page` has the app's name, one field and "Open", under every address of the app.
- `password-wrong` says where the password is. After five wrong tries there is a wait, also for the right one.
- `password-signed-in` leads to the address that was asked for. A wait doesn't touch it.
- `password-changed` sends an open page back to the password page.
- `password-cannot-open` says what is wrong when the app can't open, and keeps the details and the button until after signing in.

## How to get to it (user POV)

- Put `PASSWORD='...'` in `.env`, start the app again and open any of its addresses.

## Driving it with verify.mjs

- **Something to keep.** Run `$V project "Locked"`, `$V send "Before" '["Safe."]'` and `$V reply "Safe."`. The reply shows.
- **A Backup of it.** Run `$V compose exec -T app sh -c "rm -r /backups/2*"`, `$V compose restart app`, `timeout 60 sh -c "until $V compose exec -T app ls /backups | grep -qx '2.*Z'; do sleep 1; done"` and `$V compose exec -T app sh -c "ls -l /backups/2*"`. Prints `data.zip`, `files.json` and `needs.json`.
- **The open page is asked.** Run `$V password 'a $b # c'`, `$V wait "Password" 30`, `$V gone "Safe."` and `$V proof password-page`. The picture shows the app's name, one field and "Open", and nothing of the app.
- **Wrong.** Run `$V fill "Password" "wrong"`, `$V click button "Open"`, `$V wait "That isn't the password. It's in the .env file beside compose.yaml."` and `$V proof password-wrong`. The picture shows the sentence below the field.
- **Right.** Run `$V fill "Password" 'a $b # c'`, `$V click button "Open"`, `$V reply "Safe."` and `$V doctor`. Prints `ok` and `the app signs the Learner in`.
- **The wait.** Another device tries five times. Run `for i in 1 2 3 4 5; do curl -s -d password=wrong "$($V eval location.origin | tr -d '"')/sign-in" || exit 1; done`. Prints `Wait 30 seconds, then try again.`. Run `$V open /settings` and `$V wait "Building the concept map"`. This device notices nothing.
- **Can't open.** The data is marked as converted by the next version. Run `$V compose exec -T app sh -c 'cd /app && node --input-type=module -e "$0"' 'import fs from "node:fs"; import { convex } from "./server/convex.ts"; fs.writeFileSync("/tmp/version.jsonl", JSON.stringify({ owner: "learner", data: 99 })); await convex(["import", "--table", "version", "--replace", "--yes", "/tmp/version.jsonl"]);'`, `$V compose restart app`, `$V open /`, `$V wait "Restore that backup" 60` and `$V proof password-older-signed-in`. The picture shows the button, because this device is signed in. Run `curl -s "$($V eval location.origin | tr -d '"')"`. Prints `This version is older than your data` and `To restore it, sign in.`. Prints no `Restore that backup`.
- **Restored.** Run `$V click button "Restore that backup"`, `$V wait "New project" 90`, `$V click link "Locked"` and `$V reply "Safe."`. The Thread is as it was.
- **Without one.** Run `$V password`, `$V open /` and `$V wait "New project"`. The app opens at once.

## Gotchas

- The wait is kept only until the app starts again.
- `$V doctor` gives the password itself, so it fails while there is a wait.
- `server/password.test.ts` tests the times, the addresses, `https` and what is refused.
