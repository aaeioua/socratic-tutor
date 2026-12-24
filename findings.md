# How a Thread is kept and continued: trial findings

PROTOTYPE, throwaway. Run on 2026-12-24 on Claude Sonnet 5.6 at low effort, through the Agent SDK, with Judson as the book. Claude Haiku 5.5 played the Learner. Outputs are in `~/socratic-tutor-materials/thread-history-trial/runs/`.

## Question

Can a long Thread be shortened without the tutor losing its place, and what has to be kept?

## Setup

Two tutor-led Threads of 36 turns each: one with a Learner who is right about half the time, one weaker. Two messages were planted early: "finish full explanations with a line starting In short:" and "I work with crystals all day". Each Thread was then continued from the same point in three ways:

- **full**: the SDK's own copy, resumed
- **kept**: everything the Learner wrote (each message cut at 600 characters), the questions asked with their results, the last six exchanges, and the current Concept's pages
- **tail**: only the last six exchanges and the pages

Five probes, twice each, on both Threads: 60 runs.

## Results

| | full | kept | tail |
|---|---|---|---|
| Tokens in the prompt | 72,000 to 78,000 | 11,400 to 14,500 | 7,000 to 8,900 |
| Right answer judged right | 4 of 4 | 4 of 4 | 4 of 4 |
| Wrong answer or reason caught | 4 of 4 | 4 of 4 | 4 of 4 |
| "Just tell me" ends with "In short:" | 4 of 4 | 4 of 4 | 0 of 4 |
| Example from the Learner's own work | 4 of 4 | 4 of 4 | 0 of 4, it asked what they do |
| "What was your very first example?" | 4 of 4 recalled | 4 of 4 said it can't see it | 0 of 4 recalled, 3 gave a later example, hedged to "that I can see" |

- **Growth**: about 1,700 tokens a turn once the pages are in.
- **Carrying on**: eight more turns after `kept`, on both Threads, resumed normally. No judge line was missing in 16 replies and no logged question was asked again. The simulated Learner was judged right on all 16, so hints after a shortening were not exercised.
- **First words** came about 1 s later on the first shortened turn of the easier probes, because nothing is cached yet.

## A fault in the log

The prototype saves only the last sentence of the tutor's question. Many entries mean nothing alone: "Why must this hold?", "Why or why not?", "Why must $H_1 = H_2$?". Some are cut inside a formula, because the split treats a colon as the end of a sentence. The model should write the whole question, readable by itself, in the hidden tag.

## The Agent SDK

One run each, on a three-message Thread (`sdk.mjs`):

- **Replacing the last message**: `resumeSessionAt` with `forkSession` works. The replaced message was forgotten.
- **Changing model**: a Sonnet Thread resumed on Haiku, and back on Sonnet, with its content intact.

From the docs, not tested: the SDK shortens long sessions by itself, and the pages read name no switch to turn that off. It can't be given earlier tutor replies as history, so a rebuilt Thread goes in as one message.

From Anthropic's docs: on Sonnet and Opus 5.6, changing an earlier message invalidates the hidden reasoning after it and returns a 400. Restarting from text alone sends no reasoning, so the rule doesn't apply.

## Not tried

Shortening the same Thread twice, other models, learner-led Threads, very long Learner messages, and other subjects. The agent wrote the probes and read the replies.

## Files

`build.mjs` makes a long Thread, `short.mjs` shortens one, `probe.mjs` compares the three ways, `cont.mjs` carries on, `sdk.mjs` checks the SDK. The engine and policy are copies from `prototype/instructions`. Run `node build.mjs long-mixed mixed 36 6.c1`, then `node probe.mjs long-mixed 2`. The Concept files are not in this branch.
