# Version

The tab "Version" in Settings says which version of the app runs, if it is the published build or a private one, and how to update it. It also says that the app doesn't look for new versions.

## Sub-features

- `version-shown` gives the version, the kind of build and the command that updates it.
- `version-narrow` can be read at a phone's width without scrolling sideways.

## How to get to it (user POV)

- Choose `Settings` at the bottom of the left column, then the tab `Version`.

## Driving it with verify.mjs

- **A private build.** Run `$V open /settings`, `$V click tab "Version"`, `$V wait "doesn't look for new versions"`, `$V proof version-shown` and `$V eval 'document.querySelector("main").innerText.split("\n").join(" ")'`. Prints `of the app`, `private build` and `compose up -d --build --force-recreate`. The picture shows all the tabs in one row, the version, and the command in a box.
- **At a phone's width.** Run `$V resize 390 844`, `$V open /settings`, `$V click tab "Version"`, `$V wait "doesn't look for new versions"`, `$V proof version-narrow` and `$V eval '[...document.querySelectorAll("main, main *")].filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1).length'`. Prints `0`. The picture shows all the tabs and text that ends inside the window. Run `$V resize 1400 900`, `$V open /settings` and `$V wait "Building the concept map"`. The window is wide again.

## Gotchas

- `$V up` always makes a private build. `npm run test:browser -- --project install tests/install/published.test.ts` makes the published one, and compares the commands of both.
- The start-up pages have another number, the data version, which counts the conversions of the data.
