# Due

Once a Concept is mastered, each of its Parts gets a date for its Review: 7 days after it was last passed, then 30, 90 and 180, by the Learner's own calendar. "I know this" gives 90 days. The Concept's details show the first of these dates. From that day on, the Concept has the mark "Due" beside "Mastered", in the list and in its details. After a miss, the details say that the Part can be reviewed at any time.

## Sub-features

- `due-next` shows the next date in a Concept's details.
- `due-mark` marks a Concept that is Due, also on a page left open past midnight. It stays mastered.
- `due-missed` says that a missed Part can be reviewed at any time.
- `due-cleared` shows no date after "I don't know this".

## How to get to it (user POV)

- Choose the Concepts tab, and then a mastered Concept.

## Driving it with verify.mjs

Preconditions:

- The sample is loaded and open. Run `$V compose exec -T app load-sample`, `$V open /`, `$V click link "Abstract Algebra (sample)"` and `$V wait "9 new Concepts are on your map."`.

- **No date.** Run `$V click button "Left and right cosets 0 of 3 Parts passed"`, `$V wait "Not asked yet"` and `$V look`. Prints `Not started`. Prints no `Next Review` and `Due`.
- **The next date.** Run `$V click button "I know this"`, `$V wait "$(date -d '+90 days' '+Next Review: %-d %b %Y')"`, `$V proof due-next` and `$V look`. Prints `Mastered` and `Next Review`. Prints no `Due`. The picture shows the date, 90 days from today, under the Concept's status.
- **Due.** The page stays open. Run `$V later 90`, `$V wait "Due for Review now" 15`, `$V proof due-mark` and `$V look`. Prints `Mastered`, `Due` and `Due for Review now`. Prints no `Next Review`. The picture shows the mark beside "Mastered", which is still green.
- **The list.** Run `$V click button "All Concepts"`, `$V wait "Cosets partition the group"`, `$V proof due-list` and `$V look`. Prints `Left and right cosets`, `Mastered`, `Due`, `Cosets partition the group` and `Not started`. The picture shows the mark on the first Concept alone.
- **Missed.** Run `$V open /`, `$V click link "Abstract Algebra (sample)"`, `$V wait "9 new Concepts are on your map."`, `$V send "Test me" "$($V turn other 'Is this one?' 'Is every coset a subgroup?')"`, `$V finished`, `$V send "Yes." "$($V turn wrong 'Not so.')"`, `$V finished`, `$V click text "Missed:"`, `$V wait "You missed a Part, so it can be reviewed at any time"`, `$V proof due-missed` and `$V look`. Prints `Learning`. Prints no `Next Review` and `Due`. The picture shows the Concept as learning, without the mark.
- **Cleared.** Run `$V click button "I don't know this"`, `$V gone "reviewed at any time"` and `$V look`. Prints `Not started`. Prints no `Next Review`.
- **Saved.** Run `$V rows settings`. Prints `"timeZone":`. Run `$V rows log`. Prints `"says": "i_know_this"`.

## Gotchas

- The mark can take ten seconds to appear on a page that was left open.
- `later` moves only the page's clock, so an answer given after it still has today's date.
