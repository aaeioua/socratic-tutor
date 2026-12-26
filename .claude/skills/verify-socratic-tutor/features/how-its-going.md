# How it's going

Settings opens as a page beside the left column, for the whole install. Its one tab, "How it's going", counts over every Project how often the next question is passed after a full explanation, how often "Just tell me" is used, how often the explanation limit is reached, and how many results were withdrawn. Each is a count with a sentence on what it means.

## Sub-features

- `going-empty` says that there is nothing to count yet.
- `going-figures` shows each measure as a count, such as "3 of 12".
- `going-narrow` opens from the menu in a narrow window.

## How to get to it (user POV)

- Choose `Settings` at the bottom of the left column, on any page.

## Driving it with verify.mjs

Preconditions:

- The database is empty. The sample is then loaded. Run `$V compose exec -T app load-sample`, `$V open /` and `$V wait "Abstract Algebra (sample)"`.

- **Nothing yet.** Run `$V click link "Settings"`, `$V wait "Nothing to count yet"`, `$V proof going-empty` and `$V look`. Prints `It stays on this install, and changes nothing by itself.`, `Nothing to count yet`, `The first three count from the version of the app that brought this page` and `tab "How it's going"`. Prints no `0 of 0` and `0%`. The picture shows Settings as the last link of the left column, and four measures without a figure.
- **Told after a miss.** Run `$V open /`, `$V click link "Abstract Algebra (sample)"`, `$V wait "9 new Concepts are on your map."`, `$V send "Hi" "$($V turn other 'What is a coset?' 'What is a coset of 2Z?')"`, `$V finished`, `$V send "Two." "$($V turn wrong 'Not so. How many are there?' 'How many cosets has 2Z?')"`, `$V finished`, `$V click button "Just tell me"`, `$V reply "Go on."` and `$V finished`. The reply has ended.
- **Passed after it.** Run `$V send "Again" "$($V turn other 'And here?' 'What is 1+2Z?')"`, `$V finished`, `$V send "The odd numbers." "$($V turn right 'Right.')"` and `$V finished`. The reply has ended.
- **The figures.** Run `$V click link "Settings"`, `$V wait "1 of 2"`, `$V proof going-figures` and `$V look`. Prints `1 of 1`, `1 of 2`, `0 of 2` and `0 of 2`. The picture shows the four figures, each with its name above and its meaning under it.
- **Saved.** Run `$V rows log`. Prints `"type": "ending"`. Run `$V rows log | grep -c '"by": "just_tell_me"'`. Prints `1`.
- **In a narrow window.** Run `$V resize 390 800`, `$V open /`, `$V click button "Open the menu"`, `$V click link "Settings"`, `$V wait "1 of 2"` and `$V proof going-narrow`. The picture shows the measures in one column, with nothing cut off. Run `$V resize 1400 900` and `$V wait "New Project"`. The left column is back.

## Gotchas

- The figures are counted when the page opens, and don't change while it stays open.
- A question counts once it has ended, so one that was only missed adds to the results alone.
