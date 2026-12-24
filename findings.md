# Review schedule: simulation findings

PROTOTYPE, throwaway. Run on 2026-12-24. Every Learner and judge here is simulated, with invented rates, so use the figures to compare rules, not to predict real results.

## What the library gives (`intervals.mjs`)

Days between reviews from ts-fsrs 6.0.1 on default settings, target recall 0.9, at least 1 day and at most 180:

| Case | FSRS-7 | FSRS-6 |
| --- | --- | --- |
| Every review passed | 5, 26, 92, 180 | 3, 14, 57, 180 |
| Miss at the 1st review, then passes | 5, **1, 1, 2, 4, 8** | 3, **1, 3, 7, 17, 38** |
| Two misses running after three passes, then passes | 5, 26, 92, **1, 1, 1, 1, 2, 3** | 3, 14, 57, **3, 1, 3, 4, 7, 12** |

- FSRS-7 wants near-daily questions after a miss. That suits a flashcard, not a broad Concept in an app opened a few times a week.
- ts-fsrs 6 needs Node 24. On Node 22, npm quietly installs 5.4.2, which only has FSRS-6. The old `fsrs()` function still uses FSRS-6 in version 6; only `DefaultScheduler` uses FSRS-7.

## What the simulation assumes

- A Concept has three Parts, each with its own memory. Recall falls to 90% after S days. S is around 2, 6 or 20 days for a Learner who forgets fast, averagely or slowly.
- A pass stretches S by up to five times, more when the Part was closer to being forgotten.
- A known Part is answered rightly 90% of the time and a forgotten one 10%. The judge passes 5% of wrong answers and fails 3% of right ones.
- A miss on a forgotten Part is retaught the same day, and any miss costs 1.5 extra questions.
- "Helps other Parts" is the chance that a question on one Part also refreshes each of the others: 0 or 0.5. The truth is unknown.
- One year, a Project opened on 40% of days, new Concepts in the first six months, and a five-week break. Figures are average true recall of all Parts over days 90 to 365.

## A list of gaps against FSRS, for the same number of questions (`frontier.mjs`)

130 Concepts, one date per Concept, no limit per visit. The list is 5, 25, 90, 180 days, scaled up or down to reach each number of questions. A miss goes back to the start.

| Learner | Helps other Parts | Questions a week | List | Even gaps | FSRS-6 | FSRS-7 |
| --- | --- | --- | --- | --- | --- | --- |
| Forgets fast | 0.5 | 30 | 80% | 55% | 73% | 56% |
| Average | 0.5 | 20 | 82% | 65% | 76% | 60% |
| Average | 0 | 30 | 66% | 61% | 63% | 59% |
| Forgets slowly | 0.5 | 15 | 89% | 83% | 86% | 83% |
| Forgets slowly | 0 | 20 | 79% | 77% | 77% | 76% |

After a miss, going back one step instead of to the start was about as good.

## One date per Concept or per Part, with a limit per visit (`capped.mjs`)

Three visits a week, list of 5, 25, 90, 180 days. With dates per Part, a visit asks at most one question per Concept. Cells show recall and questions a week.

| Learner | Helps other Parts | 40 Concepts, 5 a visit: Concept | Same: Part | 130 Concepts, 5 a visit: Concept | Same: Part | 130 Concepts, 10 a visit: Concept | Same: Part |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Fast | 0 | 56%, 16 | 71%, 21 | 37%, 23 | 38%, 24 | 52%, 39 | 60%, 44 |
| Fast | 0.5 | 75%, 10 | 90%, 16 | 54%, 21 | 50%, 22 | 72%, 27 | 77%, 38 |
| Average | 0 | 66%, 12 | 86%, 17 | 55%, 21 | 57%, 22 | 66%, 30 | 78%, 37 |
| Average | 0.5 | 81%, 7 | 95%, 13 | 73%, 18 | 67%, 20 | 81%, 20 | 87%, 34 |
| Slow | 0 | 78%, 8 | 95%, 13 | 77%, 18 | 79%, 19 | 80%, 21 | 91%, 33 |
| Slow | 0.5 | 89%, 6 | 98%, 12 | 87%, 15 | 84%, 17 | 89%, 16 | 95%, 31 |

- **Dates per Part** keep more, for more questions. When five a visit can't keep up, the two are within 6 points either way.
- **7, 30, 90, 180 days** came within 1 point of 5, 25, 90, 180 in every case with dates per Part.
- **The list gets long**: with dates per Part, over 100 Concepts were due at once in every 130-Concept case above.

## Order when the list is too long (`schedule.mjs`, part E)

Longest overdue first, most at risk first, least at risk first and shortest gap first were within about 2 points of each other, at 3 or 5 a visit.

## Do review answers distort the BKT fit? (`pollute.py`)

60 Concepts, three reviews each after mastery, true slip about 0.12, two runs of 20 simulated Learners.

| Still known at each review | Slip fitted up to first mastery | Slip fitted on everything |
| --- | --- | --- |
| 95% | 0.10 | 0.13 |
| 85% | 0.10-0.11 | 0.16-0.17 |
| 70% | 0.10-0.11 | 0.20-0.21 |

Forgetting shows up as slip. The effect on mastery was small: 3-4% wrongly mastered instead of 2-3%.

## Limits

- The memory model is made up. It isn't FSRS's own, which may count against FSRS here.
- All the simulated Learners were retaught successfully the day they missed. The rule finally chosen sometimes leaves a missed Part for the next visit, and that was not simulated.
- Ordinary tutoring between reviews, early passes and "I know this" were not simulated.

## Running it

`npm install` on Node 24, then `node intervals.mjs`, `node schedule.mjs`, and `node frontier.mjs x 6 0.5` or `node capped.mjs x 6 0.5` (S, then the chance of helping other Parts). `python3 pollute.py 1` needs numpy, and uses `fit.py` from `prototype/mastery-rules`.
