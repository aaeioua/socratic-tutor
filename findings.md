# Lookups and citations inside a Thread

PROTOTYPE, throwaway. 2026-12-24. Judson only (openly licensed). Outputs stay in `~/socratic-tutor-materials/lookup-trial/runs/`.

19 scripted Learner messages, one run each: 9 need pages the tutor wasn't given, 8 don't, 2 are not in the book. `run.mjs` is the first prompt, `run2.mjs` the second. The scripts import from the folders of the search and tutor-turn trials. BM25 stood in for Convex's text search.

| | Looked up when needed | Looked up needlessly | Quotes found on the cited page |
| --- | --- | --- | --- |
| Sonnet, first prompt | 9 of 9 | 0 of 8 | 27 of 27 |
| Haiku, first prompt | 4 of 9 | 0 of 8 | all it gave (few) |
| Sonnet, second prompt | 9 of 9 | 0 of 8 | 26 of 26 |
| Haiku, second prompt | 8 of 9 | 0 of 8 | 15 of 16 |

- **Second prompt**: the hidden judge line gains `"pages": "enough" | "look_up" | "not_in_book"`, so the model has to decide every time. Then `<find>{"search": [...]}</find>` or `<find>{"pages": [...]}</find>` replaces the reply. No tool calling.
- **Citations**: `[p. N "4 to 10 exact words"]`; the app hides the words and uses them to find the place (`quote.mjs`). The 27 from Sonnet's first run were also all in the PDF's own text layer.
- **Weak spots**: 3 of 42 citations in the second runs left a sentence that didn't read complete without the hidden words. Both off-book questions were called off-book from the contents list, without a search. Nobody checked whether each cited place supports the sentence.
- Cost: Sonnet about $0.02 a message, 3 to 11 s with lookups.
