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

- **Auto.** Run `$V proof theme-auto` and `$V look`. Prints `radio "Auto" checked`. The picture shows a dark page only if this computer is set to dark.
- **Dark.** Run `$V click radio "Dark"`, `sleep 1` and `$V proof theme-dark`. The picture shows all of the page dark but the book's paper.
- **Kept.** Run `$V open /`, `$V wait "New Project"`, `$V proof theme-kept` and `$V look`. Prints `radio "Dark" checked`. The picture shows a dark page.
- **Wrong address.** Run `$V open /nowhere`, `$V wait "There is no page at this address."`, `$V proof theme-not-found`, `$V click link "See your Projects"` and `$V wait "New Project"`. The link leads back. The picture shows a dark page.
- **Light.** Run `$V click radio "Light"`, `sleep 1` and `$V proof theme-light`. The picture shows a light page.
- **Menu.** Run `$V resize 390 844`, `$V click button "Open the menu"`, `$V click radio "Dark"`, `sleep 1`, `$V proof theme-menu` and `$V look`. Prints `radio "Dark" checked`. The picture shows the menu, still open and dark.
- **Back to Auto.** Run `$V click radio "Auto"`, `$V resize 1400 900`, `$V proof theme-auto-again` and `$V look`. Prints `radio "Auto" checked`. The picture shows the page as it was in `theme-auto`.

## Gotchas

- The page shown while the app starts has the system's theme, whatever was chosen. [Open the app](open-the-app.md) has the steps to see it.
- `verify.mjs` can't change the system's theme or open a second tab. `tests/browser/theme.test.ts` does both.
- In a narrow window, `click text "Dark"` finds the hidden left column first and fails. `click radio` finds the one in the menu.
- The choice stays in the browser until `down`, so end on Auto.
