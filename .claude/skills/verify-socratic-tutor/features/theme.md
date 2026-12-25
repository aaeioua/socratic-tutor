# Theme

At the foot of the left column the Learner chooses Auto, Light or Dark. Auto is the default and follows the system. The browser remembers the choice, and every open tab follows it. The book's page keeps its white paper.

## Sub-features

- `theme-auto` follows the system until the Learner chooses.
- `theme-choose` changes the page at once.
- `theme-kept` keeps the choice when the page is loaded again.
- `theme-menu` offers the same choice in the menu of a narrow window.
- `theme-starting` follows the system on the page shown while the app starts.

## How to get to it (user POV)

- Open any page in a wide window, and look at the foot of the left column.
- In a narrow window, press `Open the menu`.

## Driving it with verify.mjs

Preconditions:

- No theme has been chosen since `up`, and a new Project is open. Run `$V project "Theme"`.

- **Auto.** Run `$V look`, `$V eval 'matchMedia("(prefers-color-scheme: dark)").matches'` and `$V proof theme-auto`. Prints `radio "Auto" checked`, then `true` if this computer is set to dark. The picture is dark only if it is.
- **Dark.** Run `$V click radio "Dark"`, `sleep 1` and `$V proof theme-dark`. All of the page is dark but the book's paper.
- **Kept.** Run `$V open /`, `$V wait "New Project"`, `$V look` and `$V proof theme-kept`. Prints `radio "Dark" checked`, and the page is dark.
- **Wrong address.** Run `$V open /nowhere`, `$V wait "There is no page at this address."`, `$V proof theme-not-found` and `$V click link "See your Projects"`. This page is dark too.
- **Light.** Run `$V click radio "Light"` and `$V proof theme-light`. The page is light.
- **Menu.** Run `$V resize 390 844`, `$V click button "Open the menu"`, `$V click radio "Dark"` and `$V proof theme-menu`. The menu stays open and is dark, with Dark chosen.
- **Back to Auto.** Run `$V click radio "Auto"`, `$V resize 1400 900` and `$V proof theme-auto-again`. The page looks as it did in `theme-auto`.
- **Starting page.** Follow "Starting page" in [Open the app](open-the-app.md). The page has the system's theme, whatever was chosen.

## Gotchas

- `verify.mjs` can't change the system's theme or open a second tab. `tests/browser/theme.test.ts` does both.
- In a narrow window, `click text "Dark"` finds the hidden left column first and fails. `click radio` finds the one in the menu.
- The choice stays in the browser until `down`, so end on Auto.
