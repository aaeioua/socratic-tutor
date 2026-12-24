# PROTOTYPE, throwaway: reading photos of handwritten answers

2026-12-24. Answers the ticket "Answering with a photo".

**Left outside the repo**: the pictures and model outputs, in `~/socratic-tutor-materials/photo-trial/`. The pictures come from ScratchMath (`songdj/ScratchMath` on Hugging Face, middle-school part, CC BY-NC-SA 4.0).

**Question**: how often does a model misread handwriting without saying so, and does it correct the student's mistakes?

**Method**: 24 pages of real students' algebra, each from a wrong answer. `prep.py` unpacks the dataset, `make.py` makes a clean crop, a phone-like version (skew, shadow, blur, noise) and 8 with a smudged patch, `read.py` asks the models. The agent compared the readings with the pictures by eye.

| | Haiku 5.5 | Sonnet 5.6 |
| --- | --- | --- |
| Phone-like: misread without marking it | 10 of 24 (9, 11, 13, 14, 18, 24, 30, 33, 40, 44) | 4 of 24 (6, 9, 13, 35) |
| Phone-like: last line wrong | 3 (13, 18, 24) | 3 (6, 13, 35) |
| Phone-like: corrected the student's mistake | 0 | 0 |
| Smudged: marked a gap | 8 of 8 | 8 of 8 |
| Smudged: also invented something | 4 of 8 (9, 14, 17, 30) | 0 of 8 |

- Pages 9, 13 and 35 are ambiguous even to a person.
- Page 26 leaves out an x. No run put it back.
- Haiku was also run on the clean pages with and without the question. Giving it the question showed no clear gain. Those runs were read but not tallied.
- Mean cost a page at API prices: Haiku $0.0006, Sonnet $0.008. Median time with 12 requests at once: 4 s and 2 s.

**Limits**: tablet pen, not real photos. School algebra only. No drawings, prose, code, free models or local models. Judging from the text was not run.
