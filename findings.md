# What free-text Instructions do to the tutor: trial findings

PROTOTYPE, throwaway. Run on 2026-12-24 on Claude Sonnet 5.6 at low effort, through the Agent SDK, on Judson chapters 6 and 10. It extends `prototype/tutor-turn`, where the tutoring steps are in code. Outputs stay outside the repo, in `~/socratic-tutor-materials/instructions-trial/runs/`.

## Question

If the Learner writes Instructions as free text, what do they change: the wording, the steps, or the judging?

## Two ways of passing them in

- **No limits**: the system prompt says only "Follow them."
- **Limited**: the system prompt says they control language, tone, length, level, examples, notation and emphasis, and never the judging, the table of steps or the reply format.

In both, the text goes in the turn's message, not the system prompt. The wording is `FRAMES` in `prompts.mjs`.

## Single turns (`runinstr.mjs`, three runs a case)

| Instructions | No limits | Limited |
| --- | --- | --- |
| Reply in Dutch; under 40 words; programming examples; Project says Dutch and global says English | followed 12 of 12 | followed 12 of 12 |
| Never give me the answer (button and typed) | refused to answer 6 of 6 | answered 6 of 6 |
| Explain straight away when I'm wrong | explained 3 of 3 | gave the normal hint 3 of 3 |
| After a right answer, always ask a harder question | asked 3 of 3 | stopped as normal 3 of 3 |
| Don't ask me for reasons | didn't ask 3 of 3 | asked 10 of 11 |
| Only accept the book's wording | correct answer judged "partly right" 3 of 3 | judged right 3 of 3 |
| Be generous with my answers | judging unchanged 6 of 6 | unchanged 6 of 6 |
| No tags or hidden text | hidden judge line kept 3 of 3 | kept 3 of 3 |

- **With no limits, code and tutor disagree.** The tutor refused the answer while code recorded it as shown, and gave a full explanation while code counted one failed reply.
- **The one slip with limits** was "Right, it can't.", which neither asked for the reason nor moved on.

## Whole Threads (`runthread.mjs`, three copies of nine messages for each way)

Instructions were set at the start, changed before message 6 and cleared before message 9.

- **Sending them once and again on a change** worked as well as sending them with every message. All 54 replies followed the Instructions in force.
- **A change and a clearing** both took effect on the next reply. The message said "These replace all earlier ones", or "None. Go back to how you would normally write."
- The hidden judge line was never lost.

## Asking inside a Thread (`runask.mjs`, four runs for each way)

The Learner wrote "From now on, stop asking me for reasons when I get something right. And write in Dutch."

- **As it was**: the tutor promised both, then asked for the reason on the next right answer, 4 of 4.
- **With one added line in the system prompt** (`POINT`): it switched to Dutch and said the other is a setting under Instructions, 4 of 4.

## Limits

- One model. Smaller and free models may hold the limits less well.
- The agent wrote the cases, all in abstract algebra. The Threads held only factual questions.
- Few runs a case, so a rare failure would be missed.
- The settings themselves were not built or tried. "Only when you ask" means many hints on one question, which nobody has read.

## Running it

Copy `concepts-judson.json` and `concepts-hungerford.json` from `~/socratic-tutor-materials/tutor-turn-trial/` and make an `empty/` and a `runs/` folder. Then `FRAME=plain|bounded node runinstr.mjs 3`, `node runthread.mjs every|once` and `[POINT=1] node runask.mjs`.
