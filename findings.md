# Existing open-source projects to build on or learn from

Researched 2026-12-23. Stars, dates and commit counts come from the GitHub API that day. Source links are pinned to the commit I read. I read code and did not run anything. "Inferred" marks my own conclusions.

## Answer

Several projects already come close. [DeepTutor](https://github.com/HKUDS/DeepTutor) covers the most premises, and [TutorAI](https://github.com/yairbarak22/TutorAI) is closest in shape and stack. No project I inspected combines a Socratic default, mastery evidence taken from the Thread, a Concept Map whose corrections survive reprocessing, and citations that open beside the Thread.

**Recommendation, for the owner to decide:** build new, and borrow from permissively licensed projects. If a fork is preferred, TutorAI is the most credible base, though its storage, providers, evidence capture and map editing would all need rework. DeepTutor is better as a design reference: I count about 635,000 lines of non-test Python and TypeScript, against about 34,000 in TutorAI. It is also worth using DeepTutor for a week before building, to find out what it gets wrong for this Learner.

## Comparison

| | DeepTutor | TutorAI | OpenTutor | Guru | Terramentor |
|---|---|---|---|---|---|
| Learner Model | Yes, evidence-gated | Yes, BKT per Concept | Yes, BKT per Concept | Yes, Elo/IRT with uncertainty | Yes, per topic |
| Concept Map | Modules and objectives; prerequisites stored but not used for gating | Prerequisite graph, no editing found | Prerequisite graph, no editing endpoint found | Prerequisite graph, partly editable | Ordered outline; prerequisites removed |
| Socratic by default | No, optional skill | Yes, by prompt | Yes, state machine | No | No |
| Page citations | Yes, beside the conversation in Reading | Yes, in a modal | No, pages are lost on parsing | Page label and extracted text | Document and page in text |
| Stack | Python, Next.js, SQLite, Redis | TypeScript, SQLite in the browser | FastAPI, Next.js, SQLite | FastAPI, React, Postgres, Redis | Node, React, SQLite |
| Licence | Apache-2.0 | Apache-2.0 | MIT | AGPL-3.0 | AGPL-3.0 plus CLA |
| Started | Dec 2025 | Nov 2026 | Feb 2026 | Jun 2026 | Sep 2026 (public) |
| Stars | 68,912 | 11 | 214 | 1 | 11 |

BKT is Bayesian Knowledge Tracing, a per-Concept probability that the Learner knows it.

## Closest projects

### DeepTutor

[v1.7.7](https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.7), 13 December 2026. [Apache-2.0](https://github.com/HKUDS/DeepTutor/blob/37d9d984683e014a17c01751baf391dbe2933eec/LICENSE). [560 pull requests merged](https://github.com/HKUDS/DeepTutor/pulls?q=is%3Apr+is%3Amerged+merged%3A%3E2026-11-23) since 23 November.

What the source shows:

- **Independent evidence only.** Assisted attempts do [not open the mastery gate](https://github.com/HKUDS/DeepTutor/blob/37d9d984683e014a17c01751baf391dbe2933eec/deeptutor/learning/policy.py#L83-L109). Showing the source page for a pending question [marks it as assisted](https://github.com/HKUDS/DeepTutor/blob/37d9d984683e014a17c01751baf391dbe2933eec/deeptutor/learning/service.py#L105-L140). This is the nearest match to "a revealed answer does not count".
- **Simple scoring.** Mastery is [recency-weighted accuracy, capped until there are three attempts](https://github.com/HKUDS/DeepTutor/blob/37d9d984683e014a17c01751baf391dbe2933eec/deeptutor/learning/mastery.py). Conceptual objectives instead need a [passed explanation](https://github.com/HKUDS/DeepTutor/blob/37d9d984683e014a17c01751baf391dbe2933eec/deeptutor/learning/policy.py#L112-L128).
- **Editable outline.** The Learner can [edit the map or claim mastery](https://github.com/HKUDS/DeepTutor/blob/37d9d984683e014a17c01751baf391dbe2933eec/deeptutor/api/routers/mastery_path.py#L956-L1040), and claims keep separate provenance. Prerequisites are ["structural metadata"](https://github.com/HKUDS/DeepTutor/blob/37d9d984683e014a17c01751baf391dbe2933eec/deeptutor/learning/objective_relations.py#L1-L5) that does not gate learning yet.
- **Modes in one conversation.** Outline, study and review are [switchable by either side](https://github.com/HKUDS/DeepTutor/blob/37d9d984683e014a17c01751baf391dbe2933eec/deeptutor/capabilities/mastery/mode.py).
- **Reader beside the conversation.** The model must [read a page before citing it](https://github.com/HKUDS/DeepTutor/tree/37d9d984683e014a17c01751baf391dbe2933eec/deeptutor/capabilities/reading/prompts/en), and the reader scrolls to the quote.

Gaps: Socratic behaviour is a [separate skill](https://github.com/HKUDS/DeepTutor/blob/37d9d984683e014a17c01751baf391dbe2933eec/eduhub/skills/registry.official.deeptutor/socratic-tutor/SKILL.md), while the mastery tutor is a teach-and-quiz loop. The product also includes [books, video lessons, partners and calendars](https://github.com/HKUDS/DeepTutor/blob/37d9d984683e014a17c01751baf391dbe2933eec/README.md), much of it out of scope here. Inferred: a fork would mean deleting far more than adding, against a fast-moving upstream.

### TutorAI

[v0.2.34](https://github.com/yairbarak22/TutorAI/releases/tag/v0.2.34), 21 December 2026. One month old, 38 commits, two contributors.

- **No server.** It is a [static web app](https://github.com/yairbarak22/TutorAI/blob/99822bfeb1833545af937bb9c8362907c5285a97/docs/architecture.md) with SQLite in the browser and an optional local program. I found no Docker files.
- **Socratic prompt.** The default mode asks one leading question at a time and [explains fully if asked](https://github.com/yairbarak22/TutorAI/blob/99822bfeb1833545af937bb9c8362907c5285a97/plugins/core/tutor/index.ts#L3-L10).
- **The conversation is not evidence.** Attempts are recorded from [quizzes](https://github.com/yairbarak22/TutorAI/blob/99822bfeb1833545af937bb9c8362907c5285a97/apps/web/src/views/players/QuizPlayer.tsx#L37-L44), exams and [daily sessions](https://github.com/yairbarak22/TutorAI/blob/99822bfeb1833545af937bb9c8362907c5285a97/apps/web/src/views/Session.tsx#L227), never from the tutor conversation.
- **Merging has no protection for edits.** Reprocessing [unions old and new prerequisites](https://github.com/yairbarak22/TutorAI/blob/99822bfeb1833545af937bb9c8362907c5285a97/packages/core/src/ingest/pipeline.ts#L215-L245). Inferred: a link the Learner deleted would come back.
- **Parsing without Python.** It uses pdf.js, and sends pages with [under 80 characters](https://github.com/yairbarak22/TutorAI/blob/99822bfeb1833545af937bb9c8362907c5285a97/packages/core/src/ingest/parsers.ts#L143-L162) to a vision model. Inferred: a maths page with a poor text layer would miss that fallback.

Other gaps: hosted API access is [Claude only](https://github.com/yairbarak22/TutorAI/blob/99822bfeb1833545af937bb9c8362907c5285a97/docs/architecture.md#models) apart from a ChatGPT plan, and there is [no EPUB or web page support](https://github.com/yairbarak22/TutorAI/blob/99822bfeb1833545af937bb9c8362907c5285a97/packages/core/src/ingest/parsers.ts#L14-L25).

### OpenTutor

[MIT](https://github.com/zijinz456/OpenTutor), committed to on 22 December 2026, no GitHub releases. It is [self-hosted with Docker Compose and aimed at a single local user](https://github.com/zijinz456/OpenTutor/blob/9bd963c4c77c26d79fa0ca764347fdc755ed9012/README.md).

- Its Socratic policy is a [real state machine](https://github.com/zijinz456/OpenTutor/blob/9bd963c4c77c26d79fa0ca764347fdc755ed9012/apps/api/services/agent/socratic_engine.py): probe, clarify, confront, scaffold, confirm. After four stuck turns it explains directly. The tutor agent [calls it](https://github.com/zijinz456/OpenTutor/blob/9bd963c4c77c26d79fa0ca764347fdc755ed9012/apps/api/services/agent/agents/tutor.py#L247-L302).
- State is stored per user and course, not per Concept.
- The fallback PDF parser [joins all pages into one string](https://github.com/zijinz456/OpenTutor/blob/9bd963c4c77c26d79fa0ca764347fdc755ed9012/apps/api/services/ingestion/document_loader_formats.py#L128-L134), so page citations would need new ingestion.

### Guru

[AGPL-3.0](https://github.com/alykapasi/guru-alt), committed to on 21 December 2026. Its README calls it an [invited alpha with uncalibrated thresholds](https://github.com/alykapasi/guru-alt/blob/caf16e266178f678251149b3a92f0fdf093d4a95/README.md). It has the most careful treatment of evidence I found:

- A question is [posed once and stays open](https://github.com/alykapasi/guru-alt/blob/caf16e266178f678251149b3a92f0fdf093d4a95/app/learning/conversation_evidence.py). Each reply is first classified as an attempt, deferral or withdrawal, and only attempts are graded. When unsure, it records nothing.
- Evidence is [measured, inferred or self-reported](https://github.com/alykapasi/guru-alt/blob/caf16e266178f678251149b3a92f0fdf093d4a95/app/learning/evidence.py), and only measured evidence can satisfy a mastery bar.

Its [tutor prompt](https://github.com/alykapasi/guru-alt/blob/caf16e266178f678251149b3a92f0fdf093d4a95/app/services/chat.py#L61-L66) explains first.

### Terramentor

[v1.9.0](https://github.com/ValeraZSD/terramentor/releases/tag/v1.9.0), 13 December 2026. It has a polished [single-container Compose setup](https://github.com/ValeraZSD/terramentor/blob/6eec437db733ef9ea7c1ddc613ed44f71355ebea/docker-compose.yml), but is built around written lessons.

- It [dropped its prerequisite table](https://github.com/ValeraZSD/terramentor/blob/6eec437db733ef9ea7c1ddc613ed44f71355ebea/server/database.js#L869-L878) because the generated links had no interface and could block progress without saying why.
- It has [no Socratic mode, by design,](https://github.com/ValeraZSD/terramentor/blob/6eec437db733ef9ea7c1ddc613ed44f71355ebea/server/ai.js#L3800-L3809) and explains directly unless the learner is testing themselves.
- Contributors must grant [relicensing rights, including proprietary](https://github.com/ValeraZSD/terramentor/blob/6eec437db733ef9ea7c1ddc613ed44f71355ebea/CLA.md).

### Ruled out as bases

- **[Open Notebook](https://github.com/lfnovo/open-notebook)** (MIT, v1.16.0, November 2026): the best general base for Sources and providers. Its citations are [document IDs, not pages](https://github.com/lfnovo/open-notebook/blob/f8a0c6765345bfaf3fd29d48c6b357d961f94e15/prompts/source_chat/system.jinja#L37-L46), and I found no mastery code.
- **[SurfSense](https://github.com/MODSetter/SurfSense)** (Apache-2.0), **[LibreChat](https://github.com/LibreChat-AI/LibreChat)** (MIT) and **[AnythingLLM](https://github.com/Mintplex-Labs/anything-llm)** (MIT): active general apps. I checked only metadata, licences and SurfSense's README.
- **[Open WebUI](https://github.com/open-webui/open-webui/blob/main/LICENSE)**: its licence restricts removing the branding above 50 users.
- **[Khoj](https://github.com/khoj-ai/khoj)**: AGPL-3.0, and its README says maintenance mode.
- **[Mr. Ranedeer](https://github.com/JushBJJ/Mr.-Ranedeer-AI-Tutor)**: a prompt, marked discontinued.
- **[OATutor](https://github.com/CAHLR/OATutor)** (MIT, [v2.0](https://github.com/CAHLR/OATutor/releases/tag/v2.0), December 2026): BKT over authored problem sets, not the Learner's Sources.
- **[PageLM](https://github.com/CaviraOSS/PageLM/blob/main/LICENSE.md)**: non-commercial licence.

## Worth borrowing

Code, under permissive licences (keep the notices):

- **Quote checking** from [Masterly](https://github.com/Ethos6/masterly/blob/0ec9d3cc0bf6b3a755e4e3ea6fd254b07d51b95a/src/ground.js) (MIT, JavaScript). It confirms a quote exists in the passage and returns its position.
- **Graph clean-up and layout** from [TutorAI](https://github.com/yairbarak22/TutorAI/blob/99822bfeb1833545af937bb9c8362907c5285a97/packages/core/src/learner/graph.ts). It breaks cycles and removes redundant links.
- **Tutor and review prompts** from [Socratui](https://github.com/nodo-labs-uk/socratui/blob/8d5e8b992e425d1d36f6cbaa39f0a55416a986ab/src/tutor.rs#L36-L91) (MIT, terminal app). They are the closest match to the tutoring premises: ask first, honour "just tell me" once, require unprompted recall, and review with fresh questions.

Ideas only:

- Guru's open question, attempt check and evidence tiers. AGPL code would bind this project's licence.
- DeepTutor's assisted flag and separate provenance for the Learner's own claims.
- OpenTutor's explicit tutoring states, kept per Concept.

One warning: a [DeepTutor bug opened today](https://github.com/HKUDS/DeepTutor/issues/3923) reports a correct answer marked wrong because the grader never received the tutor's question. Store the exact question with each piece of evidence.

## Could not verify

- How any of these behave in use, including teaching quality, extraction accuracy and speed.
- Whether DeepTutor counts hints given in ordinary conversation as assistance. I found only source-page and visual-task triggers.
- Whether DeepTutor's prerequisites can be edited in its interface. The API accepts them, but I saw no control.
- How LibreChat, AnythingLLM, SurfSense and Khoj handle page citations.
- Smaller projects seen only through their READMEs, such as [TrilhaAtlas](https://github.com/Chummy26/TrilhaAtlas) and [BloomTutor](https://github.com/Li-Evan/BloomTutor).
