# How it's going

Settings opens as a page beside the left column, for the whole install. Its tab "How it's going" counts over every Project. It leads with how many first Reviews were passed, about 7 days after mastery, and says whether that is too few, or that it is too early to tell. Below are the same for Reviews after 30, 90 and 180 days, and then how often the next question is passed after a full explanation, how often "Just tell me" is used, how often the explanation limit is reached, and how many results were withdrawn. Each is a count, with sentences on what it means. Last, it says whether the estimate is fitted to the Learner's own answers, to how many and when, or how many more Concepts need a counted answer first. There the Learner can switch fitting off, see the values that new results go by, set the four starting values, and go back to the app's.

## Sub-features

- `going-empty` says that there is nothing to count yet.
- `going-reviews` leads with the first Reviews, and says that it is too early to tell with fewer than 30.
- `going-figures` shows each measure as a count, such as "3 of 12".
- `going-fit` says how many more Concepts need a counted answer before the estimate is fitted.
- `going-values` changes the starting values, and shows those used now.
- `going-refused` refuses a value outside its limits, with the reason.
- `going-off` switches fitting off and on again.
- `going-narrow` opens from the menu in a narrow window.

## How to get to it (user POV)

- Choose `Settings` at the bottom of the left column, on any page, then the tab `How it's going`.

## Driving it with verify.mjs

Preconditions:

- The database is empty. The sample is then loaded. Run `$V compose exec -T app load-sample`, `$V open /` and `$V wait "Abstract Algebra (sample)"`.

- **Nothing yet.** Run `$V click link "Settings"`, `$V click tab "How it's going"`, `$V wait "Not fitted yet."`, `$V proof going-empty` and `$V look`. Prints `only the fit of the estimate changes anything by itself.`, `First reviews passed`, `Nothing to count yet`, `It is too early to tell.`, `After 30 days`, `After 90 days`, `After 180 days`, `only count from the version of the app`, `Fit of the estimate`, `Not fitted yet. It needs a counted answer on 10 more concepts.`, `Values used now`, `Known beforehand`, `20%`, `Starting values` and `tab "How it's going"`. Prints no `0 of 0` and `0%`. The picture shows Settings as the last link of the left column, the first Reviews first, then three later gaps side by side, then four measures, all without a figure.
- **Told after a miss.** Run `$V open /`, `$V click link "Abstract Algebra (sample)"`, `$V wait "9 new concepts are on your map."`, `$V send "Hi" "$($V turn other 'What is a coset?' 'What is a coset of 2Z?')"`, `$V finished`, `$V send "Two." "$($V turn wrong 'Not so. How many are there?' 'How many cosets has 2Z?')"`, `$V finished`, `$V click button "Just tell me"`, `$V reply "Go on."` and `$V finished`. The reply has ended.
- **Passed after it.** Run `$V send "Again" "$($V turn other 'And here?' 'What is 1+2Z?')"`, `$V finished`, `$V send "The odd numbers." "$($V turn right 'Right.')"` and `$V finished`. The reply has ended.
- **The figures.** Run `$V click link "Settings"`, `$V click tab "How it's going"`, `$V wait "Not fitted yet."`, `$V proof going-figures` and `$V look`. Prints `1 of 1`, `1 of 2`, `0 of 2`, `0 of 2` and `It needs a counted answer on 9 more concepts.`. The picture shows the last four measures with figures, each with its name above and its meaning under it.
- **Saved.** Run `$V rows log`. Prints `"type": "ending"`. Run `$V rows log | grep -c '"by": "just_tell_me"'`. Prints `1`.
- **A value that is refused.** Run `$V resize 1400 3000`, `$V fill "Slip" "40"`, `$V click button "Save"`, `$V wait "This isn't saved. Slip has to be from 1% to 30%."` and `$V proof going-refused`. The picture shows the fit of the estimate with its switch on, the values used now, and the four starting values, with a red border around 40 alone and the reason under the buttons.
- **Own values.** Run `$V fill "Slip" "12.5"`, `$V fill "Known beforehand" "50"`, `$V click button "Save"`, `$V wait "Saved."`, `$V proof going-values` and `$V look`. Prints `Values used now`, `Known beforehand`, `50%`, `Slip`, `12.5%`, `These values are only for an estimate.` and `also a pass on every part.`. The picture shows the same values as used now and in the boxes.
- **Fitting off.** Run `$V click switch "Fit the estimate to my answers"`, `$V wait "Fitting is off. New results go by the starting values."` and `$V proof going-off`. The picture shows the switch off, and the values as they were.
- **The app's again.** Run `$V click button "Use the app's values"`, `$V wait "Saved."`, `$V click switch "Fit the estimate to my answers"`, `$V wait "Not fitted yet. It needs a counted answer on 9 more concepts."` and `$V look`. Prints `Values used now`, `Known beforehand`, `20%`, `Slip` and `10%`. Run `$V rows log | grep -c '"type": "choice"'`. Prints `4`.
- **In a narrow window.** Run `$V resize 390 800`, `$V open /`, `$V click button "Open the menu"`, `$V click link "Settings"`, `$V click tab "How it's going"`, `$V wait "1 of 2"` and `$V proof going-narrow`. The picture shows the three later gaps side by side and everything else in one column, with nothing cut off. Run `$V resize 390 4600`, `$V wait "Not fitted yet."` and `$V proof going-narrow-values`. The picture shows the switch, the values and their boxes within the width of the window. Run `$V resize 1400 900` and `$V wait "New project"`. The left column is back.

## Gotchas

- The figures are counted when the page opens, and don't change while it stays open. The switch, the fit and its values do, but not how many more Concepts it needs.
- No step here has the estimate fitted, because that takes answers on ten Concepts. `convex/fitting.test.ts` does.
- No step here has a Review counted, because the app's own clock can't be moved. `convex/measures.test.ts` does.
- A result that the Learner withdrew, by an edit or with "Photo was misread", is left out of all results. "Results withdrawn" counts only those that the tutor took back.
- A question counts once it has ended, so one that was only missed adds to the results alone.
