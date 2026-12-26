# Backups

The app copies everything into the `backups` folder once a day by itself, and on start if the last copy is more than a day old. The Learner sees nothing of it, except a line at the bottom of the left column if the last one failed.

## Sub-features

- `backup-made` makes a copy after the first start.
- `backup-failed` says that a Backup failed, and when.
- `backup-made-again` takes the line away once a Backup is made.

## How to get to it (user POV)

- Open the app. The line is above the choice of theme, on every page.

## Driving it with verify.mjs

- **Made on start.** Run `timeout 60 sh -c "until $V compose exec -T app ls /backups | grep -qx '2.*Z'; do sleep 1; done"`, `$V open /` and `$V look`. Prints no `Backup`. Run `$V compose exec -T app sh -c "ls -l /backups/2*"`. Prints `data.zip` and `files.json`.
- **A failed one.** Take the copies away and make the folder read-only, so that both tries fail, a minute apart. Run `$V compose exec -T app sh -c "rm -r /backups/2* && chmod 555 /backups"`, `$V compose restart app`, `$V open /`, `$V wait "failed. The app tries again the next day." 150`, `$V proof backup-failed` and `$V rows settings`. Prints `backupFailedAt`. The picture shows the line in red at the bottom of the left column, with the date and time, above the theme.
- **Made again.** Run `$V compose exec -T app chmod 755 /backups`, `$V compose restart app`, `$V open /`, `$V gone "The app tries again" 60`, `timeout 60 sh -c "until $V compose exec -T app ls /backups | grep -qx '2.*Z'; do sleep 1; done"` and `$V compose exec -T app sh -c "ls -l /backups/2*"`. Prints `data.zip` and `files.json`.

## Gotchas

- `$V open /` right after a restart may show the page `Starting`, which gives way to the app by itself.
- What is in a copy, that it holds no secret, and loading it into an empty install are tested by `npm run test:browser -- --project install`.
- This instance keeps its Backups in a volume, not in the checkout's `backups` folder.
