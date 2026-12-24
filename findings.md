# Processing a Source: findings

PROTOTYPE, throwaway. Run on 2026-12-24 on a Ryzen 5 5600G with 16 GB of memory. LiteParse 2.26.0, Defuddle 0.19.13, linkedom 0.18.15, fflate 0.8.4, mathml-to-latex 1.8.0. The books, page images and model replies stay outside the repo, in `~/socratic-tutor-materials/processing-trial/`. The scripts import from the folders of the parser, concept-map, map-lifecycle and stack trials.

## Finding the chapters (`contents.py`)

One run per case and model. Input is the PDF's or EPUB's outline, or the first 24 pages when there is none.

| Case | Haiku 5.5 | Sonnet 5.6 |
| --- | --- | --- |
| Hungerford, printed contents page only | 23 chapters and appendices, answers, index. All 26 page numbers right (PDF page is printed page + 22) | same |
| Hungerford, PDF outline (chapters sit below parts) | right | right |
| Judson, PDF outline | right | right |
| LeCun 2015, a paper | empty list, right | not run |
| Beezer, linear algebra EPUB, messy outline | usable: "Definitions" and "Notation" as index, but lists of theorems and examples as other, and one computation appendix as other | not run |

2 to 12 s. Haiku $0.001 to $0.004, Sonnet $0.02 to $0.07.

Chapter sizes: Judson 7 to 23 pages, up to 52k characters. Hungerford 6 to 68 pages, up to 139k characters, which doesn't fit in a 32k context.

## OCR of a scan with no text layer (`ocr.mjs`, `cvx.mjs`, `quotes.py`)

Hungerford PDF pages 259-299 rendered at 150 dpi into an image-only PDF, read with LiteParse's Tesseract and 4 workers.

- On the host: 22.9 s, 0.56 s a page, 317 MB.
- In a Convex Node action: 34.3 s, with Hungerford being parsed at the same time. Peak 1,326 MB for the process.
- 8,143 placed items.
- The English language file is downloaded from GitHub on first use. `tessdataPath` points at a local copy.
- 384 seven-word quotes without formulas, taken at random from the vision model's text: 320 exact in the OCR of the same page, 45 with 5 or 6 words in place, 19 not found.
- `ocrx.py`: Concepts extracted from the OCR text with Sonnet: 10, nearly the same as from LiteParse's text layer. $0.26, 58 s.

## A chapter in two parts (`split.py`)

Hungerford chapter 8 as pages 259-276 and 277-299, each asked for 3 to 5 Concepts, the second matched against the first. 5 + 5 Concepts, one match. The whole chapter also gives 10. Lost: Third Isomorphism Theorem and subgroups of quotient groups. Gained: "Congruence modulo a normal subgroup respects multiplication". $0.31 together, 63 s one after the other.

## EPUB (`epub.mjs`, `katex.mjs`)

| Book | Size | Time | Maths |
| --- | --- | --- | --- |
| Beezer, A First Course in Linear Algebra | 1.4M characters | 4.3 to 4.5 s, 355 MB | 10,281 MathML formulas. 1 not converted, 422 give LaTeX that KaTeX rejects |
| Thompson, Calculus Made Easy (Gutenberg) | 493k | 0.4 s | 3,754 images, all with alt text in spoken words |
| Moby-Dick | 1.2M | 0.2 s | none |
| Accessible EPUB 3 | 193k | 0.2 s | almost none |

- Every outline entry pointed at a file that exists. Only Moby-Dick has few ids to anchor a citation to (154 of 2,984 blocks), so number the blocks as well.
- Among the first rejected formulas: angle brackets after `\left`, `\hdots`, and combining marks. A few replacements may fix many, not tried.
- Showing the book's own HTML avoids the conversion for the Learner. That was not tried.

## Web pages (`web.mjs`)

Defuddle on saved copies, under 1 s each. Wikipedia "Quotient group": 14 headings, 285 formulas. Paul's notes, "Definition of the Derivative": 75 formulas. ar5iv 1706.03762: 30 headings, 127 formulas, and 23 `<math>` elements left unconverted.

## Page images (`draw.mjs`, `shots.mjs`)

- Convex answers range requests: 206, with the right `content-range`, on a 67 MB file.
- pdf.js in Firefox at 390 px, from a local server with range requests: opened Hungerford in 375 ms, drew page 288 in 136 ms and the next in 106 ms. 16 requests, 5.9 MB.
- LiteParse renders 20 pages at 150 dpi in under 1 s, 0.5 to 1.6 MB each as PNG.
- `pageLabel` holds the printed number for Judson. LeCun and Hungerford have none.

## Not tried

The whole flow from upload to Thread, OCR of a full book, a real phone, copy-protected EPUBs, OCR in other languages, blocking home network addresses, and sending figures to the tutor.
