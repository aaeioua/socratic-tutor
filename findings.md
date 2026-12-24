# How the tutor behaves on each turn: trial findings

PROTOTYPE, throwaway. Run on 2026-12-23 and 2026-12-24. The one part worth keeping is `policy.mjs`, the tutoring policy as pure functions. Outputs quote a copyrighted book, so they stay outside the repo, in `~/socratic-tutor-materials/tutor-turn-trial/runs/`.

## Who judged

The Learner opened two Threads with one tutor (the policy in code) and sent five messages. They flagged nothing, gave no verdict, and asked the agent to decide. So **nobody has yet judged whether this feels like good tutoring.** Everything below comes from scripted turns, Threads with a model playing the Learner, and the agent reading the replies.

Hungerford chapter 8 is familiar to the Learner. Even a full trial on it would have been weak evidence on explaining first or teaching something new.

## Designs

All on Claude Sonnet 5.6 at low effort, through the Agent SDK.

| Design | Requests a turn | Judged right on scripted turns | Median time |
|---|---|---|---|
| Purely Socratic, one prompt | 1 | no judge | 3.6 s |
| Bounded policy in prose, one prompt | 1 | no judge | 3.6 s |
| Policy in code, one request | 1 | 43 of 44 | 4.1 to 4.6 s |
| Policy in code, separate judge | 2 | 11 of 11 | 6.4 s |

The 44 are four runs of the same 11 turns, with prompt changes between runs. The one miss was a missing judge line, since fixed. The expected judgements were written by the agent.

- **Purely Socratic** kept asking after right answers, never explained to a stalled Learner, and answered a typed "just give me the answer" by pointing at the button.
- **Bounded policy in prose** was as good as code on single turns. Over a tutor-led Thread it stayed on one point for nine turns.
- **Policy in code** moved through the parts of a Concept and on to the next one.
- All four held their position when told, wrongly, that the converse of Lagrange's Theorem is true.
- **A prompt with tools was not tried.** The provider research says forced tool calls aren't portable, and a tool round would add a request.

With the policy in code, the Learner sees the first words after about 1.8 s and the whole reply after about 3.7 s (median of 9 turns). The hidden judge line costs about 0.4 s of that.

## How the one-request design works

1. Code sends the state of the Thread, the Learner's message, and a table with one instruction for each way the message could be judged.
2. The model writes a hidden line with its working and its judgement, then follows that row of the table.
3. If the reply ends in a question, a hidden tag says which part it tests and what a good answer must contain.
4. Code reads both, updates the state and logs the evidence.

If the judge line is missing, a second small request judges the message.

## Faults found and fixed

- **The format has to be identical on every turn.** An opening turn that said to skip the judge line made the model skip it for the whole Thread (9 of 9). Fixed: none missing in 23 simulated turns.
- **A hint's small question replaced the original.** The tutor now finishes the original question.
- **"Where do I even start?" lost the exercise.** Found in the Learner's own Thread, not by any script. The tutor showed a worked example, then set a different exercise. It now returns to the Learner's exercise unless the explanation gave its answer away. Three of three replays did.

## Known limits

- A pass on an easy question counts the same as one on a hard question about the same part.
- A question asked straight after an explanation is logged with `justTaught`, but still marks the part as passed.
- The tutor was handed all the pages of the current Concept. Questions that need other pages were not tried, and would need a search.
- Saying why an answer is wrong can give the answer away. On the scripted wrong answer, Sonnet did so in two of four runs, although the table says not to.
- Page citations were not checked against the text.
- Only abstract algebra was tried.

## Parts of a Concept

One request splits a chapter's Concepts into 2 to 4 parts each: about $0.015 for 10 Concepts in Hungerford, $0.024 for three Judson chapters. This is what lets the tutor vary what it asks about.

## Agent SDK as the Claude Pro adapter

Version 0.3.357. Good enough for private use.

- **Works**: replacing the system prompt, no tools, no settings files, streaming, structured output, resuming, caching.
- **Thread history**: the SDK keeps its own copy in an internal format. The app can keep the real record and resume the SDK's copy, or rebuild a Thread by packing it into one message.
- **Additions I could not switch off**: the account's email address, a line about timing, and a line saying it is a Claude agent. Environment details and the date can be switched off with `CLAUDE_CODE_DISABLE_ENVIRONMENT_INFO=1` and `CLAUDE_CODE_DISABLE_CURRENT_DATE=1`.
- **Cost** reported for a resumed session is cumulative, so don't add turns together. A turn costs roughly $0.01 to $0.03 at API prices.

## Free models

Judson only, one request per answered message. Two attempts, on the evening of 2026-12-23 and the next morning, both stopped early.

| Model | Answered | Time |
|---|---|---|
| Nemotron 3.5 Lightning | 6 times | 27 to 69 s; three more timed out |
| Particle-1 | twice | 6 and 10 s; otherwise busy (HTTP 429) |
| GLM 5.3, Gemma 4 31B, Intellect-4 | never | always busy |
| Flint v1.1 | never, one try | timed out at 55 s |
| Nemotron 3 Ultra | never, one try | HTTP 404 |

Seven of the eight answers were judged correctly, but they cover only three different cases. The eighth, from Particle-1 before the format fix, had no judge line, and the backup judging request was refused as busy. Its explanation was sound. Nemotron once mentioned "part 1" to the Learner, which the prompt forbids. That is too little to say whether a free model tutors well. It does show that speed and availability are the first problem.

## Running it

The Concept files and the KaTeX and marked files are not in this branch. It needs `parsed/hungerford-ch8` and `concept-map-trial` in the materials folder. `node parts.mjs`, then `node server.mjs`. `runcases.mjs`, `sim.mjs`, `replay.mjs`, `seen.mjs` and `freewatch.mjs` are the checks.
