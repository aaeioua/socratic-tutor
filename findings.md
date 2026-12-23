# Extracting a Concept Map from a real textbook: trial findings

PROTOTYPE, throwaway. Run on 2026-12-23. The outputs quote a copyrighted book, so they stay outside the repo, in `~/socratic-tutor-materials/concept-map-trial/`. The judging page there is `judge.html`; rebuild it with `python3 build.py`.

## Who judged

The Learner chose the shorter list (5 to 10 Concepts a chapter) and passed the other verdicts to the agent. So the link verdicts below were made by reading the chapter, but by the same family of model that proposed the links, and after seeing the strict grader's answers. Treat them as a check for errors, not as an independent measurement.

## Sources

Hungerford chapter 8 (41 pages, scan), Judson chapters 6, 10 and 11 (7 to 8 pages each), and LeCun 2015 (9 pages, no outline).

## Concepts

| Run on Hungerford chapter 8 | Concepts | Links |
|---|---|---|
| No target number: Sonnet twice, Opus, Haiku | 20, 22, 24, 19 | 36, 34, 34, 31 |
| No target number, LiteParse text, Sonnet | 19 | 31 |
| 5 to 10, vision text, Sonnet | 9 | 15 |
| 5 to 10, LiteParse text: Sonnet twice, Opus, Haiku | 9, 9, 10, 9 | 13, 14, 14, 11 |
| Recommended recipe, LiteParse text: Sonnet twice | 10, 10 | 14 and 12 "must", 8 and 9 "helps" |

- The three Sonnet runs asked for 5 to 10 picked the same 9 Concepts. They all left out section 8.5 (the simplicity of Aₙ), which the book marks as optional. Requiring a Concept for every section brought it back.
- LiteParse's text has wrong symbols throughout this scan, and it made no visible difference to the map.

## Links

For one list of 20 Concepts, four link sets (three Sonnet, one Opus) held 41 different links. My verdicts: 33 needed first, 7 only helpful, 1 reversed.

- **Precision was 78% to 83% for every method.** A separate request for links was no better than asking for Concepts and links together.
- **Agreement between runs doesn't show that a link is right.** All four sets agreed on 30 links, and 5 of those weren't prerequisites. One was reversed: Third Isomorphism Theorem before Subgroups of quotient groups, when Theorem 8.21 is what makes K/N a subgroup of G/N.
- **Asking for a grade works.** Graded "must" or "helps" in a second request, 32 of the 33 "must" links were right, and one good link was lost.
- **Dropping weak links afterwards leaves gaps.** Removing "Conjugation criteria → Kernel" also removed the only path from Normal subgroups to Kernel. So the grade has to be asked for along with the links.
- **The recommended recipe does that in one request.** I read none of its 26 "must" links on Hungerford as reversed or wrong. Two runs shared 12 of them, and the 2 extra in one run were one implied by a longer path and one borderline (Lagrange's Theorem → Simple groups). Some "helps" links are borderline too, such as Quotient groups → Simple groups.
- No run produced a cycle.

## Links to earlier chapters

Given the book's outline, the model names the section for each idea a chapter relies on, such as "Center of a group, 7.3". The main terms were found in the named sections in the four runs checked.

## Pages

- With Sonnet and Opus, 662 of 670 supporting quotes were found on the page cited. Three were on another page of the chapter. The other five are real sentences containing formulas, which the model retyped, so the text match missed them.
- **Haiku cited the printed page numbers** on LiteParse's text, because the running headers contain them, so every page was off by 22. All 9 of its Concept quotes were still found in the chapter, 8 of them on exactly one page. So take the page from where the quote is found, not from the model.
- One quote from a free model wasn't in the text at all.

## Cost for the 41-page chapter

| Model | Requests | Time | API price |
|---|---|---|---|
| Sonnet 5.6, 5 to 10 Concepts | 1 | 43 to 53 s | $0.26 to $0.28 |
| Opus 5.6, 5 to 10 Concepts | 1 | 46 s | $0.49 |
| Haiku 5.5, 5 to 10 Concepts | 1 | 77 s | $0.02 |

Scaled by pages, all of Hungerford would cost about $4 on Sonnet. Everything here cost about $5.40 at API prices, run on Claude Pro.

## Free models

Judson only, one request a chapter. Seven free models were tried with these prompts, and **one worked**: Particle-1 (`particle-ai/particle-1:free`).

- It answered 3 of 5 requests, taking 184 to 267 seconds. One was refused as busy, and chapter 6 ran past my 280-second limit.
- On chapter 11 it found the same 8 Concepts as Sonnet, and on chapter 10 a finer split (8 against 6). None of its links looked reversed.
- It was weaker on links. On chapter 11 it graded every link "must" and left the Correspondence Theorem with none.
- GLM-5.3, INTELLECT-4 and two Gemma 4 models were refused as busy on every try. Two Nemotron 3.5 models failed or gave no answer in 4 minutes, and Nemotron 3 Ultra returned "not found".

- Requests refused at once because a model's shared pool was busy (HTTP 429) didn't count toward the 50 a day. Most requests that timed out did. The free-of-charge research said all failed attempts count.

## A map from a goal alone

The goal was quotient groups and the First Isomorphism Theorem, starting from groups and subgroups. One request ($0.05, 28 s) gave 10 Concepts and 21 links. I found no wrong or missing Concept, and the order was sound. It left out Lagrange's Theorem, which the goal doesn't need, and added homomorphisms and isomorphisms, which Hungerford covers a chapter earlier. It is good enough to start from. One goal in a very standard subject is weak evidence for less common ones.

## Limits

One subject was judged, abstract algebra, whose books state their structure openly. The paper's map looked sensible but nobody who knows the field judged it. EPUB, web pages and whole-book extraction in one request were not tried.

## Files

`prompts2.py` holds the recommended prompt and `recipe.py` runs it. `run.py` and `prompts.py` are the earlier variants, `grade.py` the separate grading, `check.py` the quote, page and cycle checks, `agree.py` the comparison between runs, `goal.py` the goal-only map.
