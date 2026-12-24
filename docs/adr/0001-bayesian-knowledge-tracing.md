# Mastery is estimated with Bayesian Knowledge Tracing

The Learner Model estimates mastery of each Concept with Bayesian Knowledge Tracing (BKT), recomputed from a log of judged answers. The developer chose it over the moving average our research recommended. What it adds is parameters that can be fitted to the Learner's own answers or set by hand. In simulation, both methods marked about the same share of Concepts as mastered.

## Considered options

- **Moving average with fixed weights**: simpler and about as accurate, but nothing in it can be learned from the Learner's answers.
- **BKT fitted for each Concept**: one Learner gives too few answers. With five each, 99% of simulated fits pushed a parameter to nearly 0 or 1.
- **BKT for each Part of a Concept**: about 11 questions a Concept instead of 4.
- **BKT with a forgetting step**: rejected, because BKT counts answers, not days. Review dates are worked out separately.

## Consequences

- All Concepts share one fitted prior and learn. Guess and slip are fitted for each judging model, because they absorb that model's mistakes.
- Fitting uses only results up to when a Concept is first mastered. BKT has no forgetting, so later misses would be fitted as slips.
- BKT treats a Concept as one thing, so mastery also requires a pass on every Part.
- The probability is not calibrated, so the Learner sees a status, with the number only in a Concept's details.
