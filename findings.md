# Which parsers are good enough on real pages: trial findings

PROTOTYPE, throwaway. Run on 2026-12-23 on a Ryzen 5 5600G with no discrete GPU. Outputs and page images contain copyrighted text, so they stay outside the repo, in `~/socratic-tutor-materials/parser-trial/`. Open `viewer.html` there to compare every page with every parser. Rebuild it with `python3 build.py && python3 bundle.py`.

## Pages

20 pages: Hungerford PDF pages 259, 261, 266, 267, 270, 274, 283, 288, 291, 292 (scan with a hidden text layer); LeCun 2015 pages 1, 2, 3, 6 (two columns, maths not made with TeX); Judson PDF pages 44, 45, 59, 88, 141, 148 (TeX). The vision model also read the other 31 pages of Hungerford chapter 8.

## Results

| Parser | Scan | Two-column paper | TeX book | Speed | Peak memory |
|---|---|---|---|---|---|
| LiteParse 2.26 | Prose good. Maths silently wrong, because it trusts the hidden text even with OCR on | Prose good, equations in figures garbled | Most maths good. Tables, arrays and diagrams broken, ≅ read as = | Whole book in seconds | under 300 MB on the 20 pages |
| MinerU 4.4.6 `basic`, auto | Chose the hidden text, so the same maths errors | Good | Good | 11, 4 and 13 s a page | 3.6 GB |
| MinerU `basic`, forced OCR | Prose good. Believable maths errors | not run | not run | 11 s a page | 4.1 GB |
| Docling 2.159.2, forced OCR, formulas on | Prose good. Fewer symbol errors than MinerU on the pages checked, but drops a condition from a theorem | Default mode: prose good, inline maths left as plain text | stopped before finishing | 60 s a page on the scan, 3 s on the paper | not recorded for the scan |
| Claude Haiku 5.5, page image | Best. Every operation table and matrix checked was right | Good on 3 pages, refused 1 | Best. Figures reduced to one sentence | about 10 s a page, 5 or 6 at once | n/a |
| Particle-1, free on OpenRouter | not sent, copyrighted | not sent | No errors seen on 4 pages, 2 never answered | 18 to 59 s a page | n/a |

The vision model cost $0.002 a page at API prices (51 pages, $0.10). The Learner judged its version of Hungerford 270, 288 and 292 good enough to learn from.

Docling's Judson run and its default mode on the scan were stopped once the decision was made.

## Errors worth remembering

- MinerU, forced OCR: nonzero reals became positive reals (p. 288, which makes an example false), a bar over H was lost, `[ra]` became `[na]` (p. 292), and an operation table was scrambled (p. 270).
- Docling, forced OCR: condition (1) of Theorem 8.1 is missing (p. 261), and the bar over H was lost (p. 288).
- Vision model, 51 pages: dropped the opening two paragraphs of one page (p. 292), refused one page because the article is published (LeCun p. 1), and added one heading that isn't printed (p. 267).
- Vision model: silently corrected at least four misprints in the originals. All four corrections are mathematically right, but an exact-quote check against the PDF would fail there.

## Detecting trouble

- **Scans**: LiteParse's `needsOcr` misses 378 of Hungerford's 621 pages. Its `fullPageImage` flag is true on all 621 and on none of the 366 digital pages.
- **Digital pages with maths, tables or figures** (`lite/route.mjs`): the rule uses LiteParse's output alone. It picks 5 of 9 LeCun pages and 328 of 357 Judson pages.
- **Dropped text or a refusal** (`gaps.py`): look for a run of 3 or more consecutive text-layer lines missing from the output, counting only words that recur in the book. On 51 pages it flagged exactly the two real failures. A plain percentage of words kept gives false alarms.
- **Rereading** the page with the dropped paragraphs fixed it in 2 of 3 tries.
- **Scans with no text layer**: on the 10 Hungerford pages with the text removed, LiteParse's Tesseract OCR took 7 s in total and worked as the reference. The check again flagged only p. 292.
- **Wrong maths**: nothing tried detects it. MinerU's wrong p. 288 and the vision model's right one score the same. Formulas that fail to render catch only a few of the errors.

## Positions for citations

The vision model returns no coordinates. Matching each paragraph's words to the text layer's lines (`locate.py`) placed 144 of 148 paragraphs. Three of the four misses are the refusal, and one is a list of formulas. With OCR as the reference it placed all 81 on the scan. Two pages were checked by eye.

## Also noticed

- MinerU 4 has telemetry in its document server and a remote parsing option. `mineru-kit parse` uses neither unless asked.
- Free OpenRouter models were often rate-limited or unavailable, on requests well inside the daily limit.
