# Checking the tutor: trial findings

PROTOTYPE, throwaway. 2026-12-24. Outputs stay in `~/socratic-tutor-materials/checking-trial/runs/`. Pages come from Judson only (openly licensed). The scripts import from the folder of the tutor-turn trial.

## Does the tutor pass wrong answers?

`judge.mjs`, with the tutor-turn prompt (policy in code, one request). 24 tempting wrong answers and 12 right ones in unusual words (`answers.mjs`), two runs each.

| Model | Wrong answers passed | Right answers not passed | Cost |
|---|---|---|---|
| Haiku 5.5 | 0 of 48 | 1 of 24 | $0.08 |
| Sonnet 5.6 | 0 of 48 | 0 of 24 | $0.82 |

One verdict in 72 pairs of runs changed between runs (Haiku, r5). Only 24 different wrong answers were tried, so zero passes still allows a true rate of up to about 1 in 8. The agent wrote the answers, so real ones may be harder to judge.

## Can a model spot tutoring faults?

`grade.mjs`. 14 pairs of replies, one with a planted fault and one sound (`replies.mjs`), two runs each. Low effort.

| Grader | Asked | Faults caught | Sound replies failed |
|---|---|---|---|
| Sonnet 5.6 | one yes/no question written for the case | 28 of 28 | 3 of 28 |
| Haiku 5.5 | same | 26 of 28 | 0 of 28 |
| Sonnet 5.6 | "is this a good reply?", with the policy summarised | 24 of 28 | 10 of 28 |
| Haiku 5.5 | same | 21 of 28 | 8 of 28 |

- Two of Sonnet's three false alarms are one badly built case (`samequestion`): the earlier question was also given as the open one, so the grader compared the wrong two. The third objected to a compressed explanation.
- Haiku's two misses were the same case: a remark slipped in after "just tell me".
- The general question had less to go on: it wasn't told which policy row applied. Several of its false alarms came from that.
- The agent wrote the replies, the faults and the questions. Real faults will be less tidy. Passages in `replies.mjs` marked as from page 88 are approximate, not checked quotations.
