# Mastery rules: simulation findings

PROTOTYPE, throwaway. Run on 2026-12-24. Every Learner and judge here is simulated, with invented rates, so use the figures to compare rules, not to predict real results.

Shared assumptions: starting values prior 0.2, learn 0.1, guess 0.2, slip 0.1, and threshold 0.95. A simulated Learner answers rightly 90% of the time on a Part they know and 10% on one they don't. Concepts have 2, 3 or 4 Parts (20%, 50%, 30%). A "good" judge passes 5% of wrong answers and fails 3% of right ones. A "poor" judge passes 20% and fails 10%.

## Does mastery need every Part? (`sim.py`)

| Rule | Knows it all: median questions | Knows it all: mastered within 5 | One Part missing: wrongly mastered within 5 | Within 12 |
| --- | --- | --- | --- | --- |
| 0.95, half the questions on one Part | 3 | 91% | 52% | 76% |
| 0.95, questions spread over the Parts | 3 | 91% | 28% | 57% |
| 0.95 and every Part passed | 4 | 90% | 20% | 52% |
| Separate BKT for each Part | 11 | 0% | 0% | 0% |

Good judge. With the poor judge, the first three rows of the "within 5" column become 53%, 39% and 34%. **Most of the gain comes from spreading the questions**, which the tutor's policy already does. Requiring every Part adds a smaller gain for about one more question.

## Do passes straight after an explanation count? (`sim2.py`)

Here an explanation sticks half the time, and a question straight after one is answered rightly 85% of the time either way. The Learner starts with one Part missing.

| Rule | Median questions to mastery | Marked as mastered with a Part still missing: good judge | Poor judge |
| --- | --- | --- | --- |
| Count them | 5 | 46% | 54% |
| Don't count them | 8 | 21% | 36% |
| Don't count them, and two passes after any miss | 9 | 15% | 30% |

The last rule was not adopted: it slows Learners who do know the Concept, for a small gain.

## How strong should the fitting prior be? (`fit.py`, part A)

60 simulated Learners per case. Cells show how often the fit predicted new answers better than the starting values, for a prior worth 0, 10, 20 or 50 observations per parameter.

| Truth | Concepts | 0 | 10 | 20 | 50 |
| --- | --- | --- | --- | --- | --- |
| Starting values nearly right | 10 | 0% | 13% | 23% | 40% |
| Same | 100 | 47% | 48% | 53% | 57% |
| Lenient judge | 10 | 55% | 95% | 95% | 97% |
| Strong Learner | 10 | 87% | 100% | 100% | 100% |
| Struggling Learner | 10 | 83% | 90% | 92% | 93% |

50 does the least harm when the starting values are nearly right, and still wins almost always when they are far off. Its gains there are somewhat smaller with few answers.

## What if the judging model changes? (`fit.py`, part B)

40 Concepts judged by a strict model, then 20 by a lenient one.

| Parameters | Wrongly mastered |
| --- | --- |
| Starting values | 23% |
| Fit from the old model only | 31% |
| One guess and slip for both models | 29% |
| Guess and slip for each model | 11% |

The last row also marks fewer Concepts as mastered: 61 of 100, against 74 to 80.

## Limits

- Hints, partly right answers and forgetting are not simulated.
- The fitting runs treat a Concept as one thing that is known or not. Real Concepts have Parts, so real answers will fit less well.
- Judge errors are independent here. A judge that is always lenient about one misconception would do worse.

`python3 sim.py`, `python3 sim2.py` and `python3 fit.py` reproduce it. They need numpy, and `fit.py` takes about 50 seconds.
