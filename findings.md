# Whether the project can be entirely free

Checked 2026-12-23. Lines marked **Inference** are mine; the rest is what the linked source says. No model was called and nothing was benchmarked.

## Answer

**Yes, for one Learner, if tutoring runs on free hosted models with a daily cap.** Everything except the model is free, open source and runs on the Learner's own machine. The model is the only part that normally costs money, and its free options are capped, change often, and may use what you send for training.

- **At $0:** OpenRouter's free models cover roughly 12 to 25 answered messages a day.
- **At about $11 once:** the same models allow 20 times as many requests, which removes the daily cap as a practical limit.
- **Unproven:** whether a free model tutors and judges answers well enough. Only the prototypes can show that.

## Everything except the model

| Part | Free option | Catch |
|---|---|---|
| Hosting | The Learner's own machine, with Podman or Docker | Electricity, and it must be on when used |
| Reaching it from a phone | Home network, or [Tailscale Personal, free for non-commercial use](https://tailscale.com/pricing) | Tailscale needs an account |
| Storage and search | SQLite with built-in text search | None found |
| Digital PDFs, EPUB, web pages | LiteParse, Pandoc, Defuddle | None on cost |
| Scans and maths | MinerU `basic` on the CPU | 5.1 to 7.5 seconds a page, so about an hour for 500 pages |
| Embeddings, if used | Small Apache-2.0 models on the CPU | Up to about 2 GB of memory for the largest one tested |
| Mastery and review | BKT and FSRS are formulas run in the app | None |
| Code hosting and builds | GitHub: [standard runners are free for public repositories](https://docs.github.com/en/billing/concepts/product-billing/github-actions), and [the container registry is currently free](https://docs.github.com/en/billing/concepts/product-billing/github-packages) | A private repository has limits |
| Writing the code | By hand, or [Copilot Free](https://docs.github.com/en/copilot/concepts/billing/individual-plans) with a limited allowance | Claude Pro is [$20 a month](https://claude.com/pricing), so using it is not free, only already paid for |

The parsing, storage and embedding rows come from the earlier findings on `research/document-parsing` and `research/storage-and-retrieval`. Mistral OCR and vision models cost money, but were only ever optional.

## Free model access

**Inference, used below:** one answered message takes 2 to 4 requests: the reply, up to two searches, and a separate judgement of the answer.

| Route | Free allowance | Answered messages a day |
|---|---|---|
| OpenRouter, nothing bought | [50 requests a day, 20 a minute](https://openrouter.ai/docs/api-reference/limits) | 12 to 25 |
| OpenRouter, 10 credits bought once | [1,000 a day, 20 a minute](https://openrouter.ai/docs/api-reference/limits) | 250 to 500 |
| Gemini 3.8 Flash | [Free of charge](https://ai.google.dev/gemini-api/docs/pricing). Google [doesn't publish the limits](https://ai.google.dev/gemini-api/docs/rate-limits); [one account showed 20 a day](https://imisofts.com/blog/gemini-api-free-tier-limits/) in October | 5 to 10 |
| Gemini 3.5 Flash-Lite | Same sources: free, 500 a day on that account | 125 to 250 |
| Cloudflare Workers AI | [10,000 neurons a day](https://developers.cloudflare.com/workers-ai/platform/pricing/). About 84 requests on Gemma 4 26B, at 10,000 tokens in and 1,000 out (my arithmetic) | 21 to 42 |
| Z.ai GLM-4.7-Flash | [Free](https://docs.z.ai/guides/overview/pricing). I found no official limits | Unknown |
| Ollama on this machine | No cap | Limited by speed |

**No longer usable, though many guides still list them:**

- **GitHub Models** was [retired on 30 July 2026](https://docs.github.com/en/github-models/use-github-models/prototyping-with-ai-models).
- **Mistral's** free mode now includes [no API usage](https://docs.mistral.ai/admin/user-management-finops/tier).
- **Cerebras** offers [$5 of trial credit](https://inference-docs.cerebras.ai/support/rate-limits), not a standing allowance.
- **Groq** lists [8,000 tokens a minute](https://console.groq.com/docs/rate-limits) for its chat models, and says those are the paid plan's base limits. A tutoring prompt with book passages can exceed that alone.

### Which free models exist

[OpenRouter's catalogue](https://openrouter.ai/api/v1/models) listed 11 chat models with a `:free` ID, not counting aliases or one model that only returns tool calls. On paper, all 11 accept tools and at least 256,000 tokens of context, and five read images. They include GLM-5.3, Nemotron 3 Ultra, INTELLECT-4 and Gemma 4 31B.

Three limits on relying on them:

- **They disappear.** Three free models used as examples in [OpenRouter's own guide](https://openrouter.ai/blog/tutorials/free-llm-apis-compared/) (Llama 3.3 70B, Qwen3 Coder, gpt-oss-120b), whose figures date from April, are no longer in the catalogue.
- **They fail.** Over the past day, the endpoints for INTELLECT-4 and Nemotron 3 Ultra reported 85% and 90% uptime. [Failed attempts count toward the daily cap](https://openrouter.ai/collections/free-models).
- **A fallback can cost money.** If a paid model is in the fallback list, [requests that reach it are billed](https://openrouter.ai/docs/guides/routing/model-variants/free).

### Processing a textbook

A 1,000-page book is about 330,000 words, or very roughly 450,000 tokens. **Inference:** at 20 chapters and 2 to 3 requests each, extracting Concepts takes 40 to 60 requests. That is a full day or more of OpenRouter's free allowance, or a fraction of Flash-Lite's reported one. It works if processing can pause and resume the next day. Reading a scan with a hosted vision model takes about a request a page, so scans should use the local parser.

### Local models

This machine has a Ryzen 5 5600G and 14 GB of memory. [Gemma 4's smaller versions](https://ollama.com/library/gemma4) are 4.6 to 9.5 GB and support tools and images, so some would fit. **Inference:** replies would come at single-digit tokens per second, and reading a long prompt could take minutes. That suits background work and offline use better than live tutoring. The map already says quality on small local models is not a target.

## What free costs instead

- **Google** [uses unpaid content to improve its products, and human reviewers may read it](https://ai.google.dev/gemini-api/terms). It says not to submit personal or confidential information. In the EEA, Switzerland and the UK, its paid-tier data terms apply instead.
- **NVIDIA's** free endpoints on OpenRouter [log use to improve its products](https://openrouter.ai/nvidia/nemotron-3.5-super-vl:free).
- **OpenRouter** can [refuse providers that train on prompts](https://openrouter.ai/docs/guides/privacy/provider-logging), with a separate setting for free models. **Inference:** switching that on shrinks the free list.
- **Inference:** the Learner's answers and textbook passages both go to these providers, so copyrighted books are a concern as well as privacy.
- **Google's terms may rule Gemini out.** They say the API is for ["professional or business purposes, not for consumer use"](https://ai.google.dev/gemini-api/terms), for people aged 18 or over, and that apps offered to users in the EEA, Switzerland or the UK must use paid access. Whether studying with your own key counts as consumer use is unclear to me. Read them before relying on it, and don't make it a default in a published release.

## If a little money is acceptable

Estimates from [OpenRouter's catalogue prices](https://openrouter.ai/api/v1/models), without caching, for 75 requests a day at 10,000 tokens in and 800 out, and a 1,000-page book read twice:

| Model | Study day | One book |
|---|---|---|
| GLM-5.3-Flash | $0.07 | $0.09 |
| Claude Haiku 5.5 | $0.11 | $0.14 |
| Gemini 3.5 Flash-Lite | $0.38 | $0.52 |

Buying 10 OpenRouter credits therefore does two things: it raises the free cap to 1,000 a day, and it leaves credit for a cheap paid model when free ones fail. The higher cap depends on [all-time purchases](https://openrouter.ai/docs/api-reference/limits), not on the remaining balance. Card purchases add a [5.5% fee, at least $0.80](https://openrouter.ai/docs/faq), so expect to pay about $10.80.

## What this means for the design

1. **Count requests, not only tokens.** On free models the request cap runs out first. Searching the Source before calling the model, instead of letting it search in rounds, brings a message down to 2 requests.
2. **Let each job use a different provider.** Tutoring on OpenRouter, with extraction and judging elsewhere, keeps background work from using up the tutoring allowance. Candidates are Z.ai, Cloudflare, a local model, or Flash-Lite if Google's terms fit.
3. **Processing must survive running out.** Save progress per chapter and continue when the allowance resets.
4. **Offer a free-only setting** that never falls back to a paid model.
5. **Test on a free model.** The Concept Map and tutor prototypes are planned on Claude Pro. A good result there says nothing about whether the free version is worth using.

## Not verified

- Tutoring, judging and extraction quality on any free model.
- Gemini's free limits, which come from one third-party account in October. The real figures are in the Learner's own AI Studio.
- Z.ai's limits and data terms, and NVIDIA's direct trial, whose limits aren't published.
- Local speed. Ollama is not installed here.
- Requests per message and per book, which are assumptions until the prototypes run.
