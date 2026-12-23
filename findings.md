# Provider-agnostic model access

Checked 2026-12-23. Lines marked **Inference** are mine; the rest is what the linked source says. Nothing was run against a live model.

## Answer

**Recommendation: Vercel AI SDK v7, called in-process with the Learner's own keys, behind a small interface the app owns.** Use its first-party provider packages for the big hosts and its OpenAI-compatible package for everything else. Use models.dev as the model catalogue, with every value overridable. It covers the whole list (chat, structured output, reasoning, caching, embeddings) in TypeScript, adds no service to the compose file, and is Apache-2.0. Its main costs are a breaking major about every six months and no price calculation. TanStack AI is the closest rival but only two months past 1.0. If the backend ends up in Python anyway, Pydantic AI is the better pick. No option hides the provider rules listed under "Leaks no library removes", and those affect the design more than the library choice does.

## Comparison

Streaming, tool calling and image input did not separate the options, so those columns are omitted. Cells without a link in the pi-ai row come from [its README](https://github.com/earendil-works/pi/blob/main/packages/ai/README.md).

| Option | Version, licence | Structured output | Reasoning control | Prompt caching | Embeddings | Cost | Compatible and local endpoints |
|---|---|---|---|---|---|---|---|
| **AI SDK** | [7.1.19, 23 Dec](https://registry.npmjs.org/ai), [Apache-2.0](https://github.com/vercel/ai/blob/main/LICENSE) | [Yes, with tools](https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data) | [One portable setting](https://ai-sdk.dev/docs/ai-sdk-core/reasoning) | [Per-provider options](https://ai-sdk.dev/providers/ai-sdk-providers/anthropic) | [Yes](https://ai-sdk.dev/docs/ai-sdk-core/embeddings) | [Tokens only](https://github.com/vercel/ai/blob/main/packages/provider/src/language-model/v4/language-model-v4-usage.ts) | [Yes](https://ai-sdk.dev/providers/openai-compatible-providers) |
| **TanStack AI** | [1.16.0, 23 Dec](https://registry.npmjs.org/@tanstack/ai), MIT | [Yes](https://tanstack.com/ai/latest/docs/comparison/vercel-ai-sdk) | [Portable, typed per model](https://tanstack.com/ai/latest/docs/chat/reasoning) | [On by default](https://tanstack.com/ai/latest/docs/advanced/prompt-caching) | [Yes](https://tanstack.com/ai/latest/docs/embeddings) | [Via third-party rate cards](https://tanstack.com/ai/latest/docs/advanced/model-prices) | [Yes](https://tanstack.com/ai/latest/docs/adapters/openai-compatible) |
| **pi-ai** | [1.11.0, 21 Dec](https://registry.npmjs.org/@earendil-works/pi-ai), MIT | [Strict tools only](https://github.com/earendil-works/pi/blob/main/packages/ai/README.md) | Portable | Yes | None found in its source | From its own catalogue | Yes, with many settings |
| **Pydantic AI** (Python) | [2.84.0, 23 Dec](https://pypi.org/project/pydantic-ai/), MIT | [Tool, native or prompted](https://github.com/pydantic/pydantic-ai/blob/main/docs/output.md) | [Portable](https://github.com/pydantic/pydantic-ai/blob/main/docs/capabilities/thinking.md) | [Portable](https://github.com/pydantic/pydantic-ai/blob/main/docs/capabilities/caching.md) | [Yes](https://pydantic.dev/docs/ai/guides/embeddings/) | [Best-effort estimate](https://github.com/pydantic/pydantic-ai/blob/main/docs/agent.md) | [Yes](https://github.com/pydantic/pydantic-ai/blob/main/docs/models/compatible-apis.md) |
| **LiteLLM** (Python or proxy) | [1.115.0, 22 Dec](https://pypi.org/project/litellm/), [MIT, except `enterprise/`](https://github.com/BerriAI/litellm/blob/main/LICENSE) | [Yes](https://docs.litellm.ai/docs/completion/json_mode) | [Yes](https://docs.litellm.ai/docs/reasoning_content) | [Yes](https://docs.litellm.ai/docs/completion/prompt_caching) | [Yes](https://docs.litellm.ai/docs/embedding/supported_embedding) | [Yes, per call](https://docs.litellm.ai/docs/completion/token_usage) | [Yes](https://docs.litellm.ai/docs/providers/openai_compatible) |
| **Mastra** | [1.91.0, 18 Dec](https://registry.npmjs.org/@mastra/core), [mixed](https://github.com/mastra-ai/mastra/blob/main/LICENSE.md) | [Yes](https://mastra.ai/docs/agents/structured-output) | Not checked | Not checked | [Yes](https://mastra.ai/models/embeddings) | [Estimates from models.dev](https://mastra.ai/docs/observability/metrics/overview) | [Yes](https://mastra.ai/models) |
| **LangChain JS** | [1.6.14, 22 Dec](https://registry.npmjs.org/langchain), MIT | [Yes](https://docs.langchain.com/oss/javascript/langchain/structured-output) | [Yes](https://docs.langchain.com/oss/javascript/langchain/models) | [Yes](https://docs.langchain.com/oss/javascript/langchain/models) | Not checked | [Tokens only](https://github.com/langchain-ai/langchainjs/blob/main/libs/langchain-core/src/messages/metadata.ts) | [Yes](https://docs.langchain.com/oss/javascript/langchain/models) |
| **OpenRouter** (hosted) | Service | [Per model](https://openrouter.ai/docs/guides/features/structured-outputs) | [Yes](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens) | [Yes](https://openrouter.ai/docs/guides/best-practices/prompt-caching) | [Yes](https://openrouter.ai/docs/api/reference/embeddings) | [Yes](https://openrouter.ai/docs/cookbook/administration/usage-accounting) | Not applicable |

**Maintenance:** every library released within the past week. Commits in the 30 days to 23 December and open issues, from GitHub's API: [AI SDK](https://github.com/vercel/ai) 501 and 606, [TanStack AI](https://github.com/TanStack/ai) 263 and 50, [pi](https://github.com/earendil-works/pi) 7,529 and 282, [Pydantic AI](https://github.com/pydantic/pydantic-ai) 2,277 and 2,537, [LiteLLM](https://github.com/BerriAI/litellm) 2,980 and 1,131, [Mastra](https://github.com/mastra-ai/mastra) 2,020 and 466, [LangChain JS](https://github.com/langchain-ai/langchainjs) 117 and 329. The monorepos cover more than the provider layer.

## Notes per option

**AI SDK**
- Majors landed July 2025, December 2025 and June 2026; [v5 and v6 still got patches on 21 December](https://registry.npmjs.org/ai).
- A bare model string [routes to Vercel's AI Gateway by default](https://ai-sdk.dev/docs/ai-sdk-core/provider-management). Always pass provider objects.
- On OpenAI-compatible endpoints, [`supportsStructuredOutputs`](https://ai-sdk.dev/providers/openai-compatible-providers) must be switched on. Otherwise the [source](https://github.com/vercel/ai/blob/main/packages/openai-compatible/src/chat/openai-compatible-chat-language-model.ts) drops the schema, asks for plain JSON and emits a warning.
- Open bugs: [reasoning signatures lost through compatible gateways](https://github.com/vercel/ai/issues/25199) (18 Nov), and [raw reasoning text dropped on Responses-style servers](https://github.com/vercel/ai/issues/25531) (26 Nov).

**TanStack AI**
- [1.0 shipped 22 October 2026](https://registry.npmjs.org/@tanstack/ai). Good defaults, and it speaks the open AG-UI protocol.
- Open bug: [compatible endpoints always get strict tool schemas, so optional fields become required](https://github.com/TanStack/ai/issues/2114).

**pi-ai**
- Its [compatibility settings](https://github.com/earendil-works/pi/blob/main/packages/ai/README.md) are the best available list of how "OpenAI-compatible" servers differ.
- [Breaking changes ship in 1.x minors](https://github.com/earendil-works/pi/blob/main/packages/ai/CHANGELOG.md) (1.1, 1.3, 1.4, 1.5, 1.8).

**LiteLLM**
- From TypeScript it means running the proxy. [Virtual keys need Postgres](https://docs.litellm.ai/docs/proxy/virtual_keys).
- Two PyPI releases [carried a credential stealer on 24 March 2026](https://docs.litellm.ai/blog/security-update-march-2026); official Docker proxy users were unaffected. Two critical proxy advisories were published on 18 December ([one](https://github.com/BerriAI/litellm/security/advisories/GHSA-pr9m-xfj5-j534), [two](https://github.com/BerriAI/litellm/security/advisories/GHSA-6g5v-v6mm-qqfv)).
- **Inference:** a poor trade for one Learner. Its price file is still useful as data.

**Mastra**
- An agent framework over [AI SDK provider packages](https://github.com/mastra-ai/mastra/blob/main/packages/core/package.json).
- Its [enterprise licence](https://github.com/mastra-ai/mastra/blob/main/ee/LICENSE) forbids redistribution and unlicensed production use, and [`@mastra/core` on npm contains `ee/` files](https://unpkg.com/@mastra/core@1.91.0/dist/auth/ee/index.js).
- **Inference:** a published Docker image might redistribute them. Get this answered before considering it.

**LangChain JS**
- Sound and maintained, with [model profiles](https://github.com/langchain-ai/langchainjs/blob/main/libs/langchain-core/src/language_models/profile.ts) for capabilities. I found no reference to Anthropic's block-binding setting (below) in its Anthropic package.

**OpenRouter**
- [5.5% fee on card credit purchases; own provider keys are free up to $25,000 a month](https://openrouter.ai/docs/faq).
- **Inference:** a good optional provider, but as the only route it breaks the local-endpoint premise.

**Direct adapters**
- The AI SDK's non-test source is about 17,000 lines for Anthropic and 3,800 for OpenAI-compatible (my count of [the repo](https://github.com/vercel/ai/tree/main/packages)).
- **Inference:** the tutor needs a fraction of that, but the hard part is tracking provider changes.

**Language cost**
- **Inference:** TypeScript loses nothing essential here. Python would gain Pydantic AI's cost estimates, at the price of a second language for the web app; its [UI adapters](https://pydantic.dev/docs/ai/integrations/ui/overview/) stream to AI SDK or AG-UI front ends. If parsing needs a Python worker anyway, compare "Python backend" with "TypeScript backend plus worker".

## Leaks no library removes

1. **Threads must be append-only on the newest models.** On Claude Opus and Sonnet 5.6, changing the system prompt, tools or an earlier message after a thinking block [returns a 400 by default](https://platform.claude.com/docs/en/build-with-claude/preserved-thinking/prefix-checks). OpenAI [may drop the reasoning instead](https://developers.openai.com/api/docs/guides/preserved-reasoning). The AI SDK [defaults to dropping blocks on 5.6](https://ai-sdk.dev/providers/ai-sdk-providers/anthropic), which can cost extra tokens. **Inference:** mode switches and edited Instructions should be appended as messages, not written into the system prompt.
2. **Forced tool calls are not portable.** [Opus 5.6 rejects them](https://platform.claude.com/docs/en/models/opus-5-6/migration-guide), and Ollama's compatible API [does not support `tool_choice`](https://docs.ollama.com/api/openai-compatibility).
3. **Structured output plus tools is unreliable locally.** In Ollama the schema [blocks tool calls](https://github.com/ollama/ollama/issues/20531) (15 Dec). vLLM [ignores schemas for some reasoning models](https://github.com/vllm-project/vllm/issues/75779) (19 Dec). **Inference:** record evidence in a separate call, validate it, and allow a retry.
4. **Anthropic's JSON output [cannot be combined with its citations feature](https://platform.claude.com/docs/en/build-with-claude/structured-outputs).**
5. **Ollama defaults to a [4k context below 24 GiB of VRAM](https://docs.ollama.com/context-length)**, and the OpenAI-style API [cannot change it](https://docs.ollama.com/api/openai-compatibility).
6. **Postgres `jsonb` reorders keys and so [breaks prompt caching](https://ai-sdk.dev/docs/troubleshooting/prompt-cache-misses-with-stored-messages).** Store messages as `json` or `text`.

## Embeddings by provider

| Provider | Embeddings |
|---|---|
| Anthropic | [None; it says so](https://platform.claude.com/docs/en/build-with-claude/embeddings) |
| xAI, DeepSeek, Groq | None listed: [xAI](https://docs.grok.com/docs/models), [DeepSeek](https://api-docs.deepseek.com/quick_start/pricing), [Groq](https://console.groq.com/docs/models) |
| OpenAI | [Yes](https://developers.openai.com/api/docs/guides/embeddings) |
| Google | [Yes; its two models' vectors are incompatible](https://aistudio.google.com/docs/embeddings) |
| Mistral, Cohere | Yes: [Mistral](https://docs.mistral.ai/inference/embeddings), [Cohere](https://docs.cohere.com/docs/cohere-embed) |
| OpenRouter | [43 models](https://openrouter.ai/api/v1/embeddings/models) |
| Ollama, llama.cpp | Yes: [Ollama](https://docs.ollama.com/api/openai-compatibility), [llama.cpp](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) |

**Inference:** the embedding model must be a separate setting from the tutor model. A Learner with only an Anthropic key needs a second key, a bundled CPU model, or search without vectors. Store the model name with each vector, because changing it means re-embedding.

## Capability and price lookup

Reliable enough for defaults and estimates, not for billing. I compared [models.dev](https://models.dev/api.json) with [LiteLLM's file](https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json) for 132 non-embedding models from Anthropic, OpenAI, Google, Mistral, xAI and DeepSeek.

- **Coverage:** LiteLLM had all 132. Both already listed Claude Opus 5.6, released two days earlier.
- **Context size:** the only chat-model differences were two Mistral models (four IDs), one Google live-translation model, and rounding on DeepSeek.
- **Input price:** no differences for Anthropic, Mistral or xAI. Google and DeepSeek differed by up to 2x, mostly because their prices vary by date and hour: Gemini 3.8 Flash [doubles on 1 January 2027](https://aistudio.google.com/docs/pricing), and DeepSeek [charges double at peak](https://api-docs.deepseek.com/quick_start/pricing).
- LiteLLM still shows Gemini 2.5 Pro's old rate, though Google [has billed it at 3.8 Flash rates since 1 December](https://aistudio.google.com/docs/deprecations).
- models.dev's default file flattens dated prices. Its [experimental v2](https://models.dev/experimental/v2.0/providers/google.json) encodes the dates and hours, and also which `tool_choice` values each model accepts.
- [Anthropic's Models API](https://platform.claude.com/docs/en/api/models/list) reports capabilities and context limits but no prices. [OpenRouter's](https://openrouter.ai/api/v1/models) reports all three, at OpenRouter's rates.
- Local models are not usefully covered. llama.cpp's [`/props` and `/v1/models`](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) report modalities and context.

**Inference:** ship a models.dev snapshot (MIT) so installs work offline, refresh it when possible, let the Learner override any value, and label costs as estimates. For unknown endpoints, probe tools, vision and structured output during setup.

## Not verified

- No live calls, so tool-calling quality and streaming behaviour are from documentation and issues.
- LiteLLM, Mastra, LangChain and OpenRouter were read less deeply than the first four; I confirmed that features are documented, not how well they work.
- "None listed" for xAI, DeepSeek and Groq means absent from the linked page, not a stated policy.
- Whether Ollama treats a machine with no GPU as "below 24 GiB" is my reading.
- Whether shipping `@mastra/core` in an image breaches its licence is a legal question.
