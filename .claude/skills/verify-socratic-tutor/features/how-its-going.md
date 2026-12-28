# How it's going

Settings opens as a page beside the left column, for the whole install. Its first tab, "How it's going", counts over every Project. It leads with how many first Reviews were passed, about 7 days after mastery, and says whether that is too few, or that it is too early to tell. Below are the same for Reviews after 30, 90 and 180 days, and then how often the next question is passed after a full explanation, how often "Just tell me" is used, how often the explanation limit is reached, and how many results were withdrawn. Each is a count, with sentences on what it means. Under them it says whether the estimate is fitted to the Learner's own answers, to how many and when, or how many more Concepts need a counted answer first.

## Sub-features

- `going-empty` says that there is nothing to count yet.
- `going-reviews` leads with the first Reviews, and says that it is too early to tell with fewer than 30.
- `going-figures` shows each measure as a count, such as "3 of 12".
- `going-fit` says how many more Concepts need a counted answer before the estimate is fitted.
- `going-narrow` opens from the menu in a narrow window.

## How to get to it (user POV)

- Choose `Settings` at the bottom of the left column, on any page.

## Driving it with verify.mjs

Preconditions:

- The database is empty. The sample is then loaded. Run `$V compose exec -T app load-sample`, `$V open /` and `$V wait "Abstract Algebra (sample)"`.

- **Nothing yet.** Run `$V click link "Settings"`, `$V wait "Nothing to count yet"`, `$V proof going-empty` and `$V look`. Prints `only the fit of the estimate changes anything by itself.`, `First Reviews passed`, `Nothing to count yet`, `It is too early to tell.`, `After 30 days`, `After 90 days`, `After 180 days`, `Fit of the estimate`, `Not fitted yet. It needs a counted answer on 10 more Concepts.`, `only count from the version of the app` and `tab "How it's going"`. Prints no `0 of 0` and `0%`. The picture shows Settings as the last link of the left column, the first Reviews first, then three later gaps side by side, then four measures, all without a figure, and the fit of the estimate under them.
- **Told after a miss.** Run `$V open /`, `$V click link "Abstract Algebra (sample)"`, `$V wait "9 new Concepts are on your map."`, `$V send "Hi" "$($V turn other 'What is a coset?' 'What is a coset of 2Z?')"`, `$V finished`, `$V send "Two." "$($V turn wrong 'Not so. How many are there?' 'How many cosets has 2Z?')"`, `$V finished`, `$V click button "Just tell me"`, `$V reply "Go on."` and `$V finished`. The reply has ended.
- **Passed after it.** Run `$V send "Again" "$($V turn other 'And here?' 'What is 1+2Z?')"`, `$V finished`, `$V send "The odd numbers." "$($V turn right 'Right.')"` and `$V finished`. The reply has ended.
- **The figures.** Run `$V click link "Settings"`, `$V wait "1 of 2"`, `$V proof going-figures` and `$V look`. Prints `1 of 1`, `1 of 2`, `0 of 2`, `0 of 2` and `It needs a counted answer on 9 more Concepts.`. The picture shows the last four measures with figures, each with its name above and its meaning under it.
- **Saved.** Run `$V rows log`. Prints `"type": "ending"`. Run `$V rows log | grep -c '"by": "just_tell_me"'`. Prints `1`.
- **In a narrow window.** Run `$V resize 390 800`, `$V open /`, `$V click button "Open the menu"`, `$V click link "Settings"`, `$V wait "1 of 2"` and `$V proof going-narrow`. The picture shows the three later gaps side by side and everything else in one column, with nothing cut off. Run `$V resize 1400 900` and `$V wait "New Project"`. The left column is back.

## Gotchas

- The figures are counted when the page opens, and don't change while it stays open.
- No step here has the estimate fitted, because that takes answers on ten Concepts. `convex/fitting.test.ts` does.
- No step here has a Review counted, because the app's own clock can't be moved. `convex/measures.test.ts` does.
- A result that the Learner withdrew, by an edit or with "Photo was misread", is left out of all results. "Results withdrawn" counts only those that the tutor took back.
- A question counts once it has ended, so one that was only missed adds to the results alone.
