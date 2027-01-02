# Backups

The app copies everything into the `backups` folder once a day by itself, and on start if the last copy is more than a day old. Settings has a tab "Backups" with when the last one was made, what to know about them, and each copy with its time, its size and "Download". If the last one failed, a line at the bottom of the left column says so and leads to that tab.

## Sub-features

- `backup-made` makes a copy after the first start.
- `backup-failed` says that a Backup failed, and when.
- `backups-tab` lists the copies, and says where they are and what isn't in them.
- `backups-narrow` fits a phone's width.
- `backup-part-missing` is a copy of which a stored file is gone, without "Download".
- `backup-failed-tab` says in the tab that the last one failed.
- `backup-made-again` takes the line away once a Backup is made.

## How to get to it (user POV)

- Open the app. The line is above the choice of theme, on every page. Press it for the tab.
- Choose `Settings` at the bottom of the left column, then the tab `Backups`.

## Driving it with verify.mjs

- **Made on start.** Run `timeout 60 sh -c "until $V compose exec -T app ls /backups | grep -qx '2.*Z'; do sleep 1; done"`, `$V open /` and `$V look`. Prints no `Backup`. Run `$V compose exec -T app sh -c "ls -l /backups/2*"`. Prints `data.zip` and `files.json`.
- **The tab.** Run `$V project "Backed up"`, `$V compose exec -T app sh -c "rm -r /backups/2*"`, `$V compose restart app`, `timeout 60 sh -c "until $V compose exec -T app ls /backups | grep -qx '2.*Z'; do sleep 1; done"`, `$V open /`, `$V click link "Settings"`, `$V click tab "Backups"`, `$V wait "Last backup: "`, `$V wait "Backups in the folder"`, `$V proof backups-tab` and `$V look`. Prints `Keep a copy somewhere else`, `They aren't encrypted`, `Your keys and the Claude sign-in aren't in them`, `compose.yaml`, `MB` and `Download the backup of`. The picture shows one copy with its time and size, and "Download" beside it.
- **At a phone's width.** Run `$V resize 390 844`, `$V open /settings/backups`, `$V wait "Backups in the folder"`, `$V proof backups-narrow` and `$V eval '[...document.querySelectorAll("main, main *")].filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1).length'`. Prints `0`. The picture shows the tabs two to a row, and all of the text inside the window. Run `$V resize 1400 900` and `$V wait "New project"`. The left column is back.
- **A part is missing.** Run `$V compose exec -T app sh -c "mv /backups/files /backups/away"`, `$V open /settings/backups`, `$V wait "A part of it is missing from the folder."`, `$V proof backup-part-missing`, `$V look` and `$V compose exec -T app sh -c "mv /backups/away /backups/files"`. The picture shows the copy without "Download".
- **A failed one.** Take the copies away and make the folder read-only, so that both tries fail, a minute apart. Run `$V compose exec -T app sh -c "rm -r /backups/2* && chmod 555 /backups"`, `$V compose restart app`, `$V open /`, `$V wait "failed. The app tries again the next day." 150`, `$V proof backup-failed` and `$V rows settings`. Prints `backupFailedAt`. The picture shows the line in red at the bottom of the left column, with the date and time, above the theme. Run `$V eval "document.querySelector('p[role=status] a').pathname"`. Prints `/settings/backups`. Run `$V open /settings/backups`, `$V wait "The disk may be full"` and `$V proof backup-failed-tab`. The picture shows the tab "Backups" open, with the failure in red and "There is no backup yet."
- **Made again.** Run `$V compose exec -T app chmod 755 /backups`, `$V compose restart app`, `$V open /`, `$V gone "The app tries again" 60`, `timeout 60 sh -c "until $V compose exec -T app ls /backups | grep -qx '2.*Z'; do sleep 1; done"` and `$V compose exec -T app sh -c "ls -l /backups/2*"`. Prints `data.zip` and `files.json`.

## Gotchas

- `$V open /` right after a restart may show the page `Starting`, which gives way to the app by itself.
- The browser that `verify.mjs` drives saves no files. `npm run test:browser` downloads a Backup and looks at what is in it.
- What is in a copy, that it holds no secret, and loading it into an empty install are tested by `npm run test:browser -- --project install`.
- This instance keeps its Backups in a volume, not in the checkout's `backups` folder.
