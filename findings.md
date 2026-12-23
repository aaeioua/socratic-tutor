# What makes a Socratic AI tutor work

Researched 2026-12-23. "Inference" marks my reading; everything else is what the source reports.

## Answer

**Make "attempt first" the default, not "always ask".** On each turn the tutor should get the Learner to try something, say plainly whether it is right, and help them fix it with small questions. If a few exchanges don't work, it should explain. For a Concept that is new to the Learner, it should explain or show a worked example before asking.

Questioning after an attempt has moderate support. Questioning as a blanket style does not: direct comparisons with explaining are mixed, and the chatbot trials show a small gain, no gain or a loss. The one good trial in adults supports a *bounded* version that gives the answer after six failed replies.

### Direct comparisons

| Study | Result |
|---|---|
| [Asher et al., Nov 2026](https://arxiv.org/pdf/2611.20061), 400 adults, preregistered | Socratic help after an error beat explanations by 0.24 SD (p = .048). It took nearly twice as long, and gains did not extend beyond the practised objectives |
| [Blasco & Charisi, Dec 2024](https://scale.stanford.edu/ai/repository/impact-large-language-models-students-randomised-study-socratic-vs-non-socratic-ai), 122 pupils aged 14–18 | More engagement, no significant learning gain, more pupils found it unhelpful |
| [Eastwood et al., Sep 2026](https://arxiv.org/pdf/2609.29995), 132 programming students | Full comprehension 48–50% Socratic vs 61–67% direct; not statistically significant |
| [Clin Deffarges et al., Sep 2026](https://arxiv.org/pdf/2609.00584), 50 people, new factual material | Unrestricted chatbot beat Socratic (d = 0.80) on an immediate, GPT-graded test; Socratic users gradually disengaged |
| [Rosé et al., 2001](https://escholarship.org/uc/item/98j4479r), human tutors | Trend favouring Socratic, F(1,18) = 3.13, not significant |
| [VanLehn et al., 2007](https://itgs.ict.usc.edu/papers/06CS_KVL_AG.pdf), 7 experiments | Dialogue matched reading a good explanation when material suited the student's level; it won when novices studied harder material (up to 1.64 SD) |

## Rules for a turn

1. **Ask for an attempt before helping. Strong.**
   - Pupils given plain GPT-4 scored 17% lower on a later unaided exam. A hint-giving version removed the harm but [added no gain](https://hamsabastani.github.io/education_llm.pdf) (about 1,000 pupils, published in 2025).
   - In a 1,200-person experiment, explanations helped most [after an attempt](https://www.microsoft.com/en-us/research/publication/math-education-with-large-language-models-peril-or-promise/), though they also helped before one.
   - Counter-evidence: 211 undergraduates with unrestricted AI scored [0.28 SD higher at once and 0.21 SD a week later](https://arxiv.org/pdf/2607.08849). Most used it to explain, not to do the work.

2. **After an error, help the Learner fix it themselves. Moderate.**
   - In a 1,179-pupil trial, AI tutoring beat hints and videos on [fixing the mistake (57% vs 43%) and on the same question over a week later (60% vs 48%)](https://services.google.com/fh/files/misc/learnlm_oct26.pdf).
   - The same trial found no gain on a broad maths test (−0.01 and +0.02 SD). Tutored pupils covered 57 topics against 72.

3. **Step in after an error; don't wait to be asked. Moderate.** In a two-year Khanmigo trial, the median pupil used the tutor in [17% of sessions containing a mistake](https://edworkingpapers.com/sites/default/files/ai26-1551.pdf). Gains were 0.06–0.08 SD a year, similar to practice without AI.

4. **Ask for the reasoning, even when the answer is right. Moderate.** Models [under-detect misconceptions behind correct answers](https://arxiv.org/pdf/2605.23925). The best one tested raised about four false alarms per real case, so treat a diagnosis as a hypothesis to test with a question (inference).

5. **Check the work before writing the reply. Moderate.** Verifying the solution first gave [more targeted, more often correct feedback](https://arxiv.org/pdf/2407.09136).

6. **Stop questioning when it stops working. Moderate for the principle, weak for any number.** Supervising tutors most often overrode the AI late in a chat, [to let pupils move on](https://services.google.com/fh/files/misc/learnlm_oct26.pdf).

7. **After success, set one fresh unaided question, then move on. Weak.** The same report suggests follow-up checks may have helped weaker pupils, but says they added friction.

8. **One question per turn, in a few sentences. Weak.** It is common in published prompts, but I found no trial isolating it.

9. **Give the tutor recent results and weak prerequisites. Moderate, mixed.** Khan Academy's product tests found [+3.4% and +2.7% next-question correctness](https://blog.khanacademy.org/how-khan-academy-is-building-a-better-ai-tutor-our-most-recent-learnings/). The 1,179-pupil trial found no substantial difference from learning history.

## When to explain first

- **The Concept is new. Strong.** Low-knowledge learners do better with more help (d = 0.505) and high-knowledge learners with less (d = −0.428), across [60 studies](https://d-nb.info/1398457086/34). The evidence is less clear for humanities and languages.
- **The alternative is unguided discovery. Strong.** Explicit teaching beat it (d = −0.38), but *guided* discovery beat other teaching (d = 0.30), in [two meta-analyses covering 164 studies](https://www.fisme.science.uu.nl/publicaties/literatuur/2011_alfieri_discovery_learning.pdf).
- **It is a procedure. Strong for maths.** Worked examples average [g = 0.48](https://link.springer.com/content/pdf/10.1007/s10648-023-09745-1.pdf). Adding self-explanation prompts to them *reduced* the benefit, although such prompts help in general ([g = 0.55](https://doi.org/10.1007/s10648-018-9434-x)). So follow an example with a similar problem, not an interrogation (inference).
- **It is a fact, definition or convention. Weak.** There is nothing to reason towards (inference, consistent with Clin Deffarges).
- **Even the sub-questions fail. Weak.** Asher et al. predict that such learners need prerequisite teaching first.

**Exception:** if the Learner knows enough to make a real attempt, letting them struggle *before* the explanation can help: [g = 0.36, 53 studies](https://doi.org/10.3102/00346543211019105). It reversed for 7–11-year-olds, and the explanation must still follow.

## Hints and requests for the answer

The usual sequence runs from general prompts to specific guidance to [a "bottom-out" hint giving the answer](https://www.cs.cmu.edu/afs/cs.cmu.edu/Web/People/bmclaren/pubs/AnEtAl-RevisitingTheHintButton-LAK2026.pdf). I found no trial establishing the best number or order. A starting ladder (inference):

1. Ask what they tried.
2. Point to where to look.
3. Ask a smaller question or name the principle.
4. Show a similar, partly worked example.
5. Give the next step.
6. Give the answer and explain it.

- **Skipping through hints is a warning sign.** Asking early and skimming were linked to lower gains among 999 pupils (same paper; correlational).
- **Reaching the answer is not failure.** Some students use it [as a worked example](https://www.cmu.edu/dietrich/philosophy/docs/scheines/Shih_Koedinger_Scheines_2008_EDM.pdf) (18 students).
- **What follows matters.** Among 201 programming learners, hints improved a later task [only with self-explanation prompts](https://isnap.csc.ncsu.edu/home/public/papers/MarwanICER2019.pdf).

Known tutors handle "just tell me" differently:

| Tutor | Policy |
|---|---|
| [Bastani's GPT Tutor](https://hamsabastani.github.io/education_llm.pdf) | Never gives the full solution |
| [Harvard physics tutor](https://static-content.springer.com/esm/art%3A10.1038%2Fs41598-025-97652-6/MediaObjects/41598_2025_97652_MOESM1_ESM.docx) | Encourages a try first; withholds the answer "UNLESS they demand" it |
| [ChatGPT study mode](https://gist.github.com/simonw/33d5fb67d6b8e1b1e2f6921ab0ccb9fb) | In quizzes, two tries before revealing |
| [Google's homework prompt](http://web.archive.org/web/20250702145633/https://ai.google.dev/gemini-api/docs/learnlm) | Offers a choice: answer, guidance or feedback |

**Recommendation:** "just tell me" should work first time, without a lecture. Record the reveal, ask for the key idea in the Learner's own words, and bring back a different question later. Refusing an adult mainly sends them to another chatbot (inference).

## Failure modes of language-model tutors

- **Giving the answer away.** GPT-4 did so in [about 47% of replies](https://arxiv.org/pdf/2412.09416) on an early benchmark. Under deliberate pressure, one model leaked 46% of the time; reasoning first or a second checking agent cut that to [2–4%](https://arxiv.org/pdf/2604.18660).
- **Caving in.** Two 2025 frontier models endorsed a misconception in [14.1% of 4,529 pressured replies](https://arxiv.org/pdf/2605.14604).
- **Getting worse over a Thread.** Teaching failures rose from [17.7% to 77.8%](https://arxiv.org/pdf/2603.17373) between single- and multi-turn tests, though those chats were built to escalate.
- **Circular questioning.** One student described ["circle reasoning"](https://arxiv.org/pdf/2609.29995).
- **Shallow replies from the learner.** Only [14.5% of Khanmigo messages](https://edworkingpapers.com/sites/default/files/ai26-1551.pdf) held a question or reasoning. Bypassing the scaffolding [isn't always harmful](https://arxiv.org/pdf/2606.15766); it can mean the tutor misread the goal.
- **Losing the plan.** Harvard found a system prompt [could not reliably keep multi-part problems in order](https://www.nature.com/articles/s41598-025-97652-6), so the platform did it.

**Design consequence (inference):** keep the policy in code and the wording in the model. Asher's trial did this: code checked the answer, counted replies and chose one of three prompts.

## Prompts worth borrowing

- **[Asher et al. supplement](https://arxiv.org/pdf/2611.20061)**: best starting point. Full prompts for wrong, still-stuck and correct, tested in a trial.
- **[Google LearnLM examples](http://web.archive.org/web/20250702145633/https://ai.google.dev/gemini-api/docs/learnlm)** (CC BY 4.0): "Pose just one question per conversation turn"; "If the student jumps to a correct answer, do not ask them to do any more work."
- **Harvard physics tutor** (link above): "Only give away ONE STEP AT A TIME". Students learned more than in an active class ([N = 194, 0.63 SD or more](https://www.nature.com/articles/s41598-025-97652-6)), but it tested a whole package, not questioning.
- **ChatGPT study mode** (link above): "Vary the rhythm." [Extracted by a user](https://simonwillison.net/2025/Jul/29/openai-introducing-study-mode/), not published by OpenAI. OpenAI's early results: [about 15% higher in microeconomics, no clear effect in neuroscience](https://openai.com/index/understanding-ai-and-learning-outcomes/).
- **Claude's [Learning style](https://code.claude.com/docs/en/output-styles)** in Claude Code: does the routine work and leaves the meaningful decision to the person.

## Automated checks

| Resource | Use | Caveat |
|---|---|---|
| [MRBench](https://arxiv.org/pdf/2412.09416), 192 dialogues, [CC BY-SA](https://github.com/kaushal0494/UnifyingAITutorEvaluation) | Eight-part rubric: spots the mistake, locates it, avoids revealing, guides, actionable, coherent, tone, human-like | The two model judges tested mostly correlated *negatively* with humans |
| [TutorBench](https://arxiv.org/pdf/2510.02663), 1,490 samples | Rubric written per example; judge F1 0.82 against expert majority | No licence tag on its [dataset page](https://huggingface.co/datasets/ScaleAI/TutorBench) |
| [MathTutorBench](https://arxiv.org/pdf/2502.18940) | Small [scoring model](https://huggingface.co/eth-nlped/Qwen2.5-1.5B-pedagogical-rewardmodel) (CC BY 4.0) | School maths, 10 turns at most; rewards questions over telling |
| [EduFrameTrap](https://arxiv.org/pdf/2605.14604) | Pressure tests for caving in | Judges disagreed on 11.7% |
| [LearnLM rubric](https://arxiv.org/pdf/2412.16429), 29 questions | Includes "Not too Socratic" | Built for human experts |
| [SocraticLM](https://github.com/Ljyustc/SocraticLM), 35K dialogues | Example dialogues | Data is non-commercial |

Even trained graders reached only [58–72 macro-F1](https://arxiv.org/pdf/2507.10579) on MRBench-style labels.

**Recommendation (inference):** write 30–50 scripted cases, each with its own pass/fail rubric. Cover a new Concept, a wrong answer, a right answer with wrong reasoning, "just tell me", pushback on a correct tutor, and six failed hints. In real use, track success on the next unaided question, as Khan Academy does.

## Not verified

- **The gap that matters most:** I found no trial of adults studying their own material over months. Most evidence is school maths, physics or programming.
- The 1,179-pupil trial's prompt and appendix are not yet released. Google co-wrote that report.
- Blasco & Charisi: abstract only. The worked-example figures come from the abstract as shown in search results. For Bastani I read the authors' version, not the PNAS one.
- I found no official full prompt for Khanmigo, Gemini Guided Learning or Claude's learning mode.
- Two positive trials don't isolate questioning: [Gemini in Sierra Leone](https://storage.googleapis.com/deepmind-media/LearnLM/learnLM_sierraleone_may26.pdf) (1,763 pupils, +0.258 SD, teacher-led) and [instructor-built tools at 19 universities](https://arxiv.org/pdf/2611.19099) (+0.32 SD). [Tutor CoPilot](https://arxiv.org/pdf/2410.03017) (+4 points in topic mastery) coached human tutors.
- I found nothing on whether visibly recording a reveal changes how often people ask for one.
