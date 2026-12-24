# How a Concept Map changes over time: trial findings

PROTOTYPE, throwaway. Run on 2026-12-24. The outputs quote a copyrighted book, so they stay outside the repo, in `~/socratic-tutor-materials/map-lifecycle-trial/runs/`.

## 1. Can a chapter be matched to a map that already exists?

Yes. One request extracts the chapter and says which of its ideas are already on the map. The prompt lists every existing Concept with its "Can ..." sentence and Parts.

27 runs, 145 matches: 24 on Sonnet 5.6 and 3 on Haiku 5.5. **The agent read every match, and nobody else has.** It is the same family of model that made them, so this checks for errors but isn't independent.

| Existing map | Chapter added | Final prompt, one run each |
| --- | --- | --- |
| Hungerford 8 (10 Concepts) | Hungerford 8 again | 10 matched, 0 new |
| Hungerford 8 | Judson 6 | 3 matched, 3 new |
| Hungerford 8 | Judson 10 | 4 matched, 0 new |
| Hungerford 8 | Judson 11 | 3 matched, 3 new |
| Judson 6, 10, 11 (23 narrower Concepts) | Hungerford 8 | 17 matched, 1 new |
| Drafted from a goal alone (10) | Hungerford 8 | 8 matched, 6 new |
| Drafted from a goal alone | Judson 11 | 6 matched, 3 new |
| Judson 6, 10, 11 | Judson 16, rings | 0 matched, 10 new |
| Judson 6, 10, 11 | Judson 13, structure of groups | 0 matched, 8 new |
| Hungerford 8 | LeCun 2015, a paper on deep learning | 0 matched, 10 new |

- **One match is doubtful**, and it came up in two runs: Judson 6 with "Classification of groups of order less than 8". Judson 6 only covers groups of prime order.
- **Rings is the hardest test here.** Its quotient rings, kernels and First Isomorphism Theorem look like the group versions. None was matched, in three Sonnet runs and one on Haiku.
- **Haiku** matched correctly in its three runs, but took 72 to 149 seconds against 13 to 66 for Sonnet.
- **Waiting links**: ideas that later chapters rely on, known only by section, were attached to a sensible Concept 10 times out of 10.
- **Cost**: Hungerford 8 took $0.23 to $0.31, about the same as without a map. All 27 runs came to about $4.30 at API prices, run on Claude Pro.

### The wording that mattered

1. Counting matches towards the 5 to 10 Concepts lost things: with a goal's map, the Third Isomorphism Theorem was reduced to a note on the First.
2. Removing that limit gave crumbs: 7 or 8 new Concepts, some of them side results such as "G/Z(G) cyclic implies G is abelian".
3. The final prompt asks which 5 to 10 Concepts it would give if the map were empty, and adds only those the map lacks. That fixed both.

Each match can also say what the chapter "adds". These were mostly small extras, such as the order of a quotient group. Some were bigger when the map's Concept was narrow, such as "injective exactly when the kernel is trivial".

## 2. Does merging two Concepts ever lose mastery?

Not if both were mastered. `exact.py` replays two runs of answers in every possible order, with the starting values 0.2, 0.1, 0.2, 0.1 and a threshold of 0.95:

- 443,440 merges of runs of up to 7 answers, each ending at first mastery: none lost it.
- 171,128 merges of any mastered runs of up to 6 answers, including ones lost and regained: none lost it.

If only one was mastered, the merge can go either way (`mergesim.py`). Say the duplicates share every Part and the second was practised later. A simulated Learner who knew both kept mastery in 84% of merges. One who had got the first by luck kept it in 3%. Fitted values were not tried.

## 3. Does splitting?

Yes, if each half is worked out from its own answers alone. One, two and three passes from the start give estimates of 0.58, 0.87 and 0.97, so a Concept mastered with three passes would split into two unmastered ones. Each half therefore has to start from the estimate it had before the split.

## Limits

One subject, abstract algebra, plus one paper. No map larger than 23 Concepts was tried, and a whole book would have about 130. Pairing Parts for a merge was not tried. Nothing was tested with real answers.

## Files

`extract.py` is the final prompt. It needs `concept-map-trial` and `tutor-turn-trial` in the materials folder. The two earlier versions are kept there as `extract-v1.py` and `extract-v2.py`.
