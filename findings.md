# Whether search needs embeddings: findings

PROTOTYPE, throwaway. Run on 2026-12-24 on a Ryzen 5 5600G with 16 GB of memory, against a self-hosted Convex 1.52.0. The books' text, the rankings and the model outputs stay outside the repo, in `~/socratic-tutor-materials/search-trial/`. This branch holds the scripts, the questions, and the numbers of the pages that answer them.

## Setup

- **Books**: Hungerford (scan, PDF pages 23-574) and Judson (digital, pages 13-322), without contents lists, answers or index. LiteParse's text, searched one book at a time.
- **Questions**: 40, each asked of both books, so 80 runs. Written by the agent before any search ran, without reading the answering pages: 8 with the book's own term, 16 without it, 8 that only make sense in their Thread, 8 with other word forms, typos or notation. `questions.mjs`.
- **Grading**: every page in any method's top 5 (2,616) was graded without saying which method found it. Haiku 5.5 graded all. Sonnet 5.6 regraded those Haiku thought relevant, and a sample of the rest. A page counts if Sonnet says it answers the question. Sonnet found no answer among 135 pages Haiku had rejected. The agent read 20 graded pages: 18 grades right, 2 generous. `gold.json` has the answering pages, a median of about 2 a question.

## Results

Share of the 80 runs with an answering page in the top 1, 3 and 5 pages.

| Method | Extra requests | Top 1 | Top 3 | Top 5 |
| --- | --- | --- | --- | --- |
| Keywords, as typed | 0 | 18 | 33 | 41 |
| Keywords, stemmed copy, common words dropped | 0 | 19 | 45 | 51 |
| Same, with the current Concept's name added | 0 | 30 | 61 | 70 |
| mdbr-leaf-ir, Concept added | 0 | 49 | 70 | 75 |
| granite-97m, Concept added | 0 | 35 | 54 | 63 |
| EmbeddingGemma 2, Concept added | 0 | 58 | 75 | 80 |
| Haiku writes 1-3 searches | 1 | 58 | 83 | 90 |
| Sonnet writes 1-3 searches | 1 | 65 | 88 | 93 |
| Same, without the book's contents list | 1 | 64 | 81 | 88 |
| Sonnet's searches fused with leaf / granite / Gemma | 1 | 63 / 51 / 65 | 84 / 80 / 85 | 88 / 90 / 89 |
| Particle-1 (free) writes them, Judson only | 1 | 63 | 90 | 98 |

Without the Concept's name, every zero-request method found 0 to 25% of the questions that need their Thread.

**The same Sonnet searches on other indexes**, top 5: whole pages 94 plain, 93 stemmed; 200-word passages 96 plain, 98 stemmed with the section title added. Stemming stops mattering once the model writes the searches.

**The design tested last** (`final.mjs`): plain index over 200-word passages, contents list in the prompt, five passages shown in full, at most two lookups. The model then names one to three pages.

| | Named an answering page | If both graders must agree | One lookup / two | Median time, both steps | Cost each at API prices |
| --- | --- | --- | --- | --- | --- |
| Sonnet 5.6 | 79 of 80 | 76 of 79 | 57 / 23 | 4.2 s | $0.022 |
| Haiku 5.5 | 71 of 80 | 68 of 79 | 46 / 34 | 4.2 s | $0.002 |

Asked 8 things neither book covers, Sonnet said so in 16 of 16 runs and Haiku in 15 of 16.

An earlier loop (`loop.mjs`: stemmed pages, snippets, up to five requests) found 80 of 80, in 2 or 3 requests.

**Naming a section** from the contents list, in the same request as the searches: an answering page was in Sonnet's first section 77 times of 80, and in one of its three every time. A section averages 7 pages. Both books have clear section titles.

**Scan text against the vision model's text**, on the 20 questions Hungerford's chapter 8 answers, Sonnet's searches, top 5: 19 with LiteParse, 18 with the vision model. Wrong symbols in the scan didn't hurt search.

## Embedding models, on this CPU

| | Memory | Chunks | Time, other jobs running | A query |
| --- | --- | --- | --- | --- |
| mdbr-leaf-ir | 0.8 GB | 2,531 | 3 min | 3 ms |
| granite-97m | 1.9 GB | 2,531 | 7 min | 5 ms |
| EmbeddingGemma 2 | 2.4 to 3 GB | 839 and 1,572 | 9 and 10 min | 21 to 59 ms |

## Convex text search

- 840 searches took 4.3 s in all, sent together.
- Words after the 16th are ignored without an error.
- No stemming, synonyms or typo tolerance. Only the last word matches as a prefix.

## Limits

- One subject, two books, questions by the agent, not a real Learner. The graders and the searchers are models from one family, which may flatter the methods that use them. Requiring both graders lowers scores by about 3 points and doesn't change the order.
- The searching was its own request. Whether the tutor notices in mid-Thread that it needs a lookup was not tried.
- Particle-1 was sent all 40 questions in one request, and wasn't tried with a second lookup.
- Hosted embedding models were not tried, because no credit was bought. Neither were several books in one search, papers, EPUB, or a book in another language than the Learner's.
- About $12 of requests at API prices, mostly Sonnet grading. The trial and the session together reached Claude Pro's five-hour limit once.
