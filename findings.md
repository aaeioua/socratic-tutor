# Storage and retrieval for one Learner

Researched 2026-12-23. **[M]** marks a measurement made for this ticket. *Inference* marks my reasoning; everything else is what the linked source states.

## Answer

**Storage:** I recommend one SQLite file. It covers relational data, BM25 full-text search and a prerequisite graph without extensions. At this scale, vectors can be plain BLOBs scanned by brute force, so no vector index is needed. Postgres 19 with pgvector 1.0 is the credible alternative. Choose it if several processes must write at once, not for scale.

**Retrieval:** I recommend giving the model three tools: show a Source's outline, keyword-search the Project, and read a page or section. Treat embeddings as an optional second ranker behind the same search tool. Published comparisons do not show that a capable model needs embeddings, but none tests a Learner who lacks the book's vocabulary. That gap deserves a small test on our own Sources before deciding.

## Storage comparison

| Option | Search features | Maturity and licence | Limits | Backup and hosting |
|---|---|---|---|---|
| **SQLite** 3.55.0 ([2026-12-07](https://www.sqlite.org/changes.html)) | [FTS5](https://www.sqlite.org/fts5.html) with `bm25()` is built in; [recursive queries](https://www.sqlite.org/lang_with.html) walk graphs; vectors via BLOBs or an extension (below) | [Public domain](https://www.sqlite.org/copyright.html) | [One writer at a time; 281 TB](https://www.sqlite.org/whentouse.html). [WAL needs all processes on one host](https://www.sqlite.org/wal.html) | One file. [`VACUUM INTO`](https://www.sqlite.org/lang_vacuum.html) or [Node's `backup()`](https://nodejs.org/api/sqlite.html) copies it live. No extra container |
| **Postgres** 19 ([2026-11-19](https://www.postgresql.org/support/versioning/)) + pgvector [1.0.0 (2026-12-08)](https://github.com/pgvector/pgvector/blob/master/CHANGELOG.md) | [Exact search by default](https://github.com/pgvector/pgvector), HNSW optional. BM25 needs [pg_textsearch](https://github.com/timescale/pg_textsearch) 1.6.1 (PostgreSQL licence) or [ParadeDB](https://github.com/paradedb/paradedb) (AGPL-3.0) | pgvector uses the [PostgreSQL-style licence](https://github.com/pgvector/pgvector/blob/master/LICENSE). *Inference:* the most mature server option | None that matter here | Second container ([~175 MB image](https://hub.docker.com/r/pgvector/pgvector/tags)). [Major upgrades need a dump or `pg_upgrade`](https://www.postgresql.org/docs/current/upgrading.html). pg_textsearch must be [preloaded](https://github.com/timescale/pg_textsearch), so *inference:* a custom image |
| **PGlite** [0.6.4](https://www.npmjs.com/package/@electric-sql/pglite) | [pgvector and pg_textsearch packages](https://pglite.dev/extensions/) | Pre-1.0, [Apache-2.0](https://github.com/electric-sql/pglite) | [Single-connection](https://pglite.dev/docs/pglite-socket) | Data directory, no server |
| **Turso** [0.8.4](https://github.com/tursodatabase/turso/releases) | Exact vector search; [full-text search is experimental](https://github.com/tursodatabase/turso) | MIT. Its makers report production use, but it is [not yet 1.0](https://github.com/tursodatabase/turso#faq) | Vector index still on the roadmap | SQLite file format |
| **libSQL** | SQLite plus a [native vector index](https://docs.turso.tech/features/ai-and-embeddings) | MIT. Its README [points new projects to Turso](https://github.com/tursodatabase/libsql) | Single writer | As SQLite |
| **DuckDB** [2.0.1](https://github.com/duckdb/duckdb/releases) | [Vector index is experimental](https://duckdb.org/docs/2.0/core_extensions/vss.html), with a corruption warning if persisted. [Full-text index does not auto-update by default](https://duckdb.org/docs/2.0/core_extensions/full_text_search.html) | MIT | [One read-write process](https://duckdb.org/docs/2.0/connect/concurrency.html) | One file |
| **LanceDB** [0.42.1](https://www.npmjs.com/package/@lancedb/lancedb) | Vector and [full-text search](https://docs.lancedb.com/search/full-text-search), with a TypeScript SDK | Apache-2.0, pre-1.0 | *Inference:* not a relational store, so a second database | Directory |

**SQLite vector extensions are in flux:**

- [sqlite-vec](https://github.com/asg017/sqlite-vec/releases): MIT or Apache-2.0; last stable release 0.1.9 (2026-03-31), last commit 2026-05-18. A funded [Node-only fork](https://www.npmjs.com/package/@photostructure/sqlite-vec) is at 2.1.1 (2026-10-10).
- [sqlite-vector](https://github.com/sqliteai/sqlite-vector) 1.2.0 (2026-11-01) is now Apache-2.0; older posts call it Elastic-licensed.
- [vec1](https://sqlite.org/vec1), from the SQLite project, is at 0.8 and must be compiled. Partition keys are still on its roadmap.

*Inference:* keep embeddings in an ordinary table keyed by chunk, Project and model. The extension then stays replaceable, or unnecessary.

## Size arithmetic

Tokens per page **[M]** (PDF text, `o200k_base` tokenizer): [Calculus Volume 1](https://assets.openstax.org/oscms-prodcms/media/documents/CalculusVolume1-OP.pdf) has 517 (873 pages); [Chemistry 2e](https://assets.openstax.org/oscms-prodcms/media/documents/Chemistry2e-OP.pdf) has 548 (1,331 pages). I use 550, and 800 as a high case for LaTeX-heavy extraction.

| | 550 tokens/page | 800 tokens/page |
|---|---|---|
| 50 books × 1,000 pages | 27.5M tokens | 40M tokens |
| ÷ 400-token chunks | 68,750 chunks | 100,000 chunks |
| × 384 dims × 4 bytes | 106 MB | 154 MB |
| × 768 dims × 4 bytes | 211 MB | 307 MB |
| Raw text, ~2,000 characters/page | ~100 MB | more |

Median query time over 100,000 chunks **[M]** (Ryzen 5 5600G, Node 22, random vectors, database in RAM):

| Search | Whole library | One-tenth partition (one Project) |
|---|---|---|
| sqlite-vec 0.1.9, 384 dims | 61 ms | 6 ms |
| sqlite-vec 0.1.9, 768 dims | 122 ms | 12 ms |
| Plain JavaScript loop, 768 dims, no extension | 103 ms | 6 ms |
| FTS5, three-term query | 18–21 ms | not measured |
| FTS5, 11 very common words | 160 ms | not measured |

**Brute force is enough**, even across all 50 books, and a search only covers one Project. A 5,000-Concept prerequisite graph is also trivial: finding every ancestor of one Concept took 0.6 ms **[M]**.

## Retrieval evidence

| Comparison | Result | Run by, and caveat |
|---|---|---|
| [Maths textbook, 628 pages, 477 questions](https://educationaldatamining.org/wp-content/uploads/2026/proceedings/2026.EDM.poster-demo-papers/2026.EDM.poster-demo-papers.386.pdf) (EDM 2026) | Right page in top 5: voyage-3-large 95.8%, BM25 85.5%, gte-large 79.9%. BM25 beat nomic-embed-text at top 1. Reranking with an LLM made results worse | Carnegie Mellon and Hong Kong. **Closest match.** Questions were generated from the pages, so shared wording flatters BM25 |
| [BM25 at scale](https://arxiv.org/abs/2607.26497) (Jul 2026) | An agent using file tools leads on small corpora; BM25 overtakes at ~10M tokens. Dense stays below both | USTC and Metastone. Enterprise documents |
| [Agents on whole books](https://arxiv.org/abs/2607.17598) (Jul 2026) | One book, English open questions: agent reading 0.72, with a one-level index 0.73, one-shot hybrid retrieval 0.62. At 20 books, raw reading falls to 0.26 and the index holds 0.46 (different agent). A second index level never helped on one book | UC Davis and others. Novels, some probably memorised |
| [READ](https://arxiv.org/abs/2608.06305) (Aug 2026) | Agent with search, outline and read tools 58.8%, BM25 51.0% (not significantly different), hybrid 29.4%, dense 15.7% | Its authors. One financial report, 51 questions |
| [Pi-Serini](https://arxiv.org/abs/2605.10848) (May 2026) | Strong model with tuned BM25: 83.1%, above released dense-retriever agents | Waterloo. Web research, and newer models than the baselines |
| [BrowseComp-Plus](https://arxiv.org/abs/2508.06600) (Aug 2025) | **Counter-evidence:** GPT-5 rose from 55.9% with BM25 to 70.1% with an 8B embedding model | Waterloo and others |
| [Budgeted agents](https://arxiv.org/abs/2603.08877) (Mar 2026) | **Counter-evidence:** hybrid +6.4 points, with reranking +9.3 | Louisiana State. HotpotQA, few searches allowed |
| [French PDFs](https://arxiv.org/abs/2609.34776) (Sep 2026) | Dense alone and simple fusion both lost to BM25; adding a reranker and query decomposition won | Capsens |

**Contents-tree navigation (PageIndex style).** VectifyAI claims [98.7% on FinanceBench](https://github.com/VectifyAI/PageIndex#benchmarks) for its own product. Independent results split:

- An agentic hybrid system [beat tree navigation 68% of the time](https://arxiv.org/abs/2511.18177) (PwC, 1,200 filings). The weak point was choosing the section from the contents.
- A PageIndex-inspired baseline [trailed BM25](https://arxiv.org/abs/2512.03413) on all three benchmarks (CUHK Shenzhen, authors of a rival method).
- Tree navigation [won 0.94 to 0.82 over vectors](https://arxiv.org/abs/2604.14222) on 50 questions (a single small study).

**Contextual chunking.** Anthropic reports failed retrievals falling [from 5.7% to 2.9%, and 1.9% with reranking](https://www.anthropic.com/engineering/contextual-retrieval) (Sept 2024, its own data), at $1.02 per million tokens. A [Bologna study](https://arxiv.org/abs/2504.19754) found it slightly ahead of late chunking, but called neither definitive.

*Inference from all this:*

1. Outline alone is risky; outline plus search plus read is well supported.
2. A Project of up to about 18 textbooks (10M ÷ 0.55M tokens) sits below the point where BM25 overtook the file-tool agent.
3. Adding a weak embedding model through simple fusion can make results worse than BM25 alone.
4. Prefixing each chunk with its chapter and section title is a free approximation of contextual chunking. I found no test of it.
5. Embeddings earn their place when the Learner's words differ from the book's, or when their language does. A capable model can also rephrase its own query.

## Embeddings on a CPU

A fallback is needed if embeddings are used at all: [Anthropic offers no embedding model](https://platform.claude.com/docs/en/build-with-claude/embeddings).

| Model | Size, dims | Licence | Speed **[M]** | One 1,000-page book |
|---|---|---|---|---|
| [mdbr-leaf-ir](https://huggingface.co/MongoDB/mdbr-leaf-ir) (English) | 23M, 384 | Apache-2.0 | 34.6 chunks/s | ~40 s |
| [granite-embedding-97m-multilingual-r2](https://huggingface.co/ibm-granite/granite-embedding-97m-multilingual-r2) (Apr 2026) | 97M, 384 | Apache-2.0 | 8.6 chunks/s | ~3 min |
| [EmbeddingGemma 2](https://huggingface.co/google/embeddinggemma-2) (autumn 2026) | 270M for text, 768 (cuts to 256) | Apache-2.0 | 2.4 chunks/s | ~10 min |
| [bekko-embedding-v1-a25m](https://huggingface.co/hotchpotch/bekko-embedding-v1-a25m) (Jul 2026) | 25M active, 384 | MIT | not run | – |
| [Qwen3-Embedding-0.6B](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B) | 596M | Apache-2.0 | not run | – |

Speeds are from Transformers.js on the machine above, quantised, with 230-word chunks (about 1,435 per book). Embedding a query took 2–18 ms. The process used about 0.5, 0.9 and 2 GB of memory respectively.

**Licence traps:** the original [EmbeddingGemma 300M](https://huggingface.co/google/embeddinggemma-300m) uses Gemma terms and is gated; [jina-embeddings-v5-text-small](https://huggingface.co/jinaai/jina-embeddings-v5-text-small) is non-commercial.

**Runtimes:**

- **TypeScript, in process:** [Transformers.js](https://www.npmjs.com/package/@huggingface/transformers) 4.3.2 (Apache-2.0) ran the three measured models under Node. [node-llama-cpp](https://www.npmjs.com/package/node-llama-cpp) (MIT) also embeds.
- **Python:** [sentence-transformers](https://pypi.org/project/sentence-transformers/) or [fastembed](https://pypi.org/project/fastembed/).
- **Either, over HTTP:** [Ollama](https://docs.ollama.com/capabilities/embeddings) or [Text Embeddings Inference](https://github.com/huggingface/text-embeddings-inference), which publishes CPU images.

*Inference:* no Python is needed for embeddings. If embeddings ship, I would start with granite-97m for its language coverage and speed. Changing model means re-embedding every Source, so store the model name with each vector.

## Could not verify

- **Learner-style questions.** I found no study using real, vague or misworded learner questions over textbooks, nor one comparing outline tools with hybrid search on textbooks.
- **Retrieval quality on our Sources.** I measured speed and size only. Recall was not tested.
- **Postgres speed.** pgvector and pg_textsearch were not benchmarked; that they cope at this size is inference.
- **Slower hardware.** Timings come from one 12-thread desktop with data in RAM. A NAS or small VPS will be slower.
- **Maths search.** I did not test how FTS5 handles LaTeX or symbols, or how extraction errors affect it.
- **PageIndex's 98.7%.** I found no independent replication.
- **EmbeddingGemma 2 release day.** Press reports say 6 October 2026; the official pages I read give no date.
