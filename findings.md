# Parsing textbooks without a GPU

Checked 2026-12-23 from documentation and source. No parser was run. "Inference" marks my reasoning; the rest is stated by the linked source.

## Answer

Recommendation, for the owner to accept or reject: parse in two passes, so that Python is optional.

1. **Every PDF**: LiteParse, in Node. It gives text, headings, page numbers and boxes in seconds, and LaTeX for TeX-made PDFs.
2. **Scanned pages, and equations the first pass misses**: an optional Python worker running MinerU `basic`. If the Learner prefers not to run it, use their vision model or Mistral OCR. If only standard open licences are acceptable, use Docling instead of MinerU.
3. **EPUB**: Pandoc. **Web pages**: Defuddle plus a sanitizer. **Reader**: pdf.js.

Reasons (inference): I found no TypeScript option that reads equations on scans locally, so an all-local install needs Python for that case only. A mandatory worker would make every install carry it.

## Comparison

"Boxes" means page number plus coordinates. CPU figures come from different machines and page sets, so don't rank tools by them.

| Option | Equations | Boxes | Published CPU speed | Code licence | Weights licence |
|---|---|---|---|---|---|
| LiteParse 2.26 (Rust, Node) | LaTeX from TeX fonts; none on scans | Yes | 5.2 pages/s on 2 vCPU, with OCRia-nano | Apache-2.0 | None needed; optional OCRia-nano is restricted |
| MinerU 4.4 `basic` (Python) | LaTeX, scans included | Yes | 5.1–7.5 s/page | Apache-2.0 plus terms | Mostly Apache-2.0 (see notes) |
| Docling 2.159 (Python) | LaTeX, off by default | Yes | 3.1 s/page, plus about 5 s per formula | MIT | Apache-2.0, CDLA-Permissive-2.0 |
| Marker 2.2 `fast` (Python) | LaTeX | Yes | 23.6 pages/s, many workers | Apache-2.0 | Restricted |
| PyMuPDF 2.3 (Python) | Not checked | Yes | 7,031 pages in 8 s, text only | AGPL or commercial | n/a |
| PaddleOCR-VL-1.8 (Python) | Strong | Yes | None found | Apache-2.0 | Apache-2.0 |
| olmOCR 2 (Python) | Strong | Not checked | GPU required | Apache-2.0 | Apache-2.0 |
| Mistral OCR 4.1 (hosted) | Typed blocks | Paragraph level | n/a, $0.004/page | n/a | n/a |
| Learner's vision model | Varies | Page only (inference) | n/a, about $0.001–0.05/page | n/a | n/a |

## Local options

**LiteParse**
- Has [Node bindings and per-block boxes](https://github.com/run-llama/liteparse), under Apache-2.0.
- Its maths module [reads TeX math fonts without a model](https://github.com/run-llama/liteparse/blob/main/crates/liteparse/src/tex_math/mod.rs) and covers only born-digital TeX. Word or InDesign textbooks get no LaTeX (inference).
- With OCRia-nano it scores [64.5 on arXiv maths and 0.0 on scanned maths](https://huggingface.co/llamaindex/OCRia-nano) in olmOCR-Bench, run by the vendor. The same page gives the CPU throughput above.
- OCRia-nano weights are [free for personal use](https://huggingface.co/llamaindex/OCRia-nano/blob/main/LICENSE), but barred to organisations above $2M revenue or funding, and to competing parsing services.
- It [flags scanned and garbled pages](https://developers.llamaindex.ai/liteparse/guides/complexity/). I saw no flag for missed equations, so we would need our own check.

**MinerU**
- `basic` needs [no GPU, 2 GB RAM minimum and a 0.8 GB model download](https://github.com/opendatalab/MinerU).
- MinerU's own tests ran 19 pages with forced OCR and formulas on four CPU threads: [97 s on an i7-12700](https://github.com/opendatalab/MinerU/blob/master/docs/archive/performance/onnx-i7-12700-webgpu-validation.md) and [143 s on a Core Ultra 5 225H](https://github.com/opendatalab/MinerU/blob/master/docs/archive/performance/onnx-intel-225h-validation.md). At that rate a 500-page scan takes roughly 45–60 minutes (inference).
- `standard` adds a vision-language model. One page took [59–67 s on CPU](https://github.com/opendatalab/MinerU/blob/master/docs/archive/performance/benchmarks/llama-ultra225h-standard-threads-linux-20261022.json), including model loading, which looks too slow for books (inference).
- The [licence](https://github.com/opendatalab/MinerU/blob/master/LICENSE.md) requires a commercial licence above 100M monthly users or $20M monthly revenue, and attribution in online services. It is no longer AGPL, [since 3.1](https://github.com/opendatalab/MinerU/blob/master/docs/en/reference/changelog.md).
- The [ONNX weight bundle](https://huggingface.co/opendatalab/MinerU-4_models_onnx) has no licence tag and says the original models keep theirs. The upstream [layout](https://huggingface.co/PaddlePaddle/PP-DocLayoutV2) and [formula](https://huggingface.co/PaddlePaddle/PP-FormulaNet_plus-M) models are Apache-2.0. I did not trace the table models.
- The official [Docker image](https://github.com/opendatalab/MinerU/blob/master/docs/en/quick_start/docker_deployment.md) is built on vLLM and CUDA, so we would build a CPU image ourselves.

**Docling**
- [MIT](https://github.com/docling-project/docling). Weights: [layout](https://huggingface.co/docling-project/docling-layout-heron) and [tables](https://huggingface.co/docling-project/TableFormerV2) Apache-2.0, [formulas](https://huggingface.co/docling-project/CodeFormulaV2) CDLA-Permissive-2.0. This is the cleanest licence set of the tools that read equations on CPU.
- [Formula reading is off by default](https://github.com/docling-project/docling/blob/main/docs/usage/enrichments.md).
- A contributor measured [511 s for 99 formulas on an i7-12700](https://github.com/docling-project/docling/pull/4548) (October 2026), and 554 s for the whole 58-page paper with OCR and tables off.
- Docling's 2025 paper reports [3.1 s/page on average, 0.79 s median](https://arxiv.org/html/2501.17887v1) on x86, without formulas. Its 2024 report shows [2.4–6.2 GB peak memory](https://arxiv.org/html/2408.09869v5). Both predate the current version.
- The CPU server image is [4.4 GB](https://github.com/docling-project/docling-serve).

**Marker, Surya and Indra**
- Much faster on CPU than MinerU or Docling by published figures, and reads equations on scans. The [23.6 pages/s](https://github.com/datalab-to/marker) is concurrent throughput. The underlying Indra OCR managed [3.8 pages/s on 4 cores](https://github.com/datalab-to/indra/blob/main/docs/benchmarks.md).
- Its README reports `fast` at 82.5 on arXiv maths in one benchmark and 23.4 in another, and I found no explanation there.
- The [weights licence](https://github.com/datalab-to/marker/blob/master/MODEL_LICENSE) exempts personal use, but otherwise bars organisations above $5M revenue or funding, and competing products. Clause 8 also asks that the same licence apply to the model's *output*. That is a poor fit for an open-source default (inference).
- [Indra Tiny](https://huggingface.co/datalab-to/indra-tiny) is Apache-2.0 but [has no maths](https://huggingface.co/datalab-to/indra-ocr).

**Others**
- PyMuPDF is [AGPL or commercial](https://pymupdf.readthedocs.io/en/latest/about.html), and 2.x [absorbed PyMuPDF4LLM](https://pypi.org/project/pymupdf4llm/). It would constrain the project's own licence (inference).
- [pdf.js](https://github.com/mozilla/pdf.js) (Apache-2.0) and [pypdfium2](https://github.com/pypdfium2-team/pypdfium2) (Apache-2.0/BSD-3-Clause) render pages and extract text. They don't produce headings or LaTeX (inference).
- PaddleOCR-VL [supports x64 CPUs](https://github.com/PaddlePaddle/PaddleOCR/blob/main/docs/version3.x/pipeline_usage/PaddleOCR-VL.en.md), with [Apache-2.0 weights](https://huggingface.co/PaddlePaddle/PaddleOCR-VL-1.8).
- olmOCR [requires a GPU](https://github.com/allenai/olmocr). [dots.ocr](https://huggingface.co/dots-studio/dots.ocr) is a 3B MIT model; I found no CPU figure.

## Hosted options

| Service | Price per 1,000 pages |
|---|---|
| [Mistral OCR 4.1](https://docs.mistral.ai/models/model-cards/ocr-4-1) | $4, or [$2 in batch](https://mistral.ai/news/ocr-4) (stated for OCR 4) |
| [LlamaParse](https://www.llamaindex.ai/pricing) | $3.75 cost-effective, $12.50 agentic; 10,000 free credits a month |
| [Azure Document Intelligence](https://prices.azure.com/api/retail/prices) | $10 layout, plus $6 for [the formula add-on](https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/concept/add-on-capabilities) |
| [Google Document AI](https://cloud.google.com/document-ai/pricing) | $1.50 OCR, plus $6 for maths; layout parser $10 |
| [Datalab](https://www.datalab.to/pricing) | $1.33 fast, $4 balanced, $10 accurate |

**The Learner's vision model.** My estimate assumes one page image in, 2,000 tokens out and no reasoning tokens. Claude's docs give [1,500–3,000 text tokens a page and at most 1,568 for the image](https://platform.claude.com/docs/en/build-with-claude/pdf-support); Gemini's give [1,120 at high resolution](https://aistudio.google.com/docs/document-processing).

| Model | Estimated cost per page |
|---|---|
| [Claude Haiku 5.5](https://platform.claude.com/docs/en/about-claude/pricing) | $0.001 |
| [Gemini 3.5 Flash-Lite](https://aistudio.google.com/docs/pricing) | $0.005 |
| Gemini 3.8 Flash, 2027 price | $0.017 |
| Claude Sonnet 5.6 | $0.023 |
| Claude Opus 5.6 | $0.046 |

Sending one page per request preserves the page number. Finer positions would mean matching the reply to boxes from a local pass (inference).

## EPUB and web pages

- **EPUB has no fixed pages**, so a citation needs a chapter and element anchor instead (inference).
- Pandoc 3.15 [keeps ids as `filename#id`](https://github.com/jgm/pandoc/blob/main/src/Text/Pandoc/Readers/EPUB.hs) and [converts MathML to TeX](https://github.com/jgm/pandoc/blob/main/src/Text/Pandoc/Readers/HTML.hs). It is [GPL-2.0-or-later](https://github.com/jgm/pandoc/blob/main/COPYRIGHT), so call it as a separate program (inference).
- Docling reads EPUB but [loses anchor targets](https://github.com/docling-project/docling/blob/main/docs/examples/epub_conversion.ipynb).
- [Defuddle](https://github.com/kepano/defuddle) 0.19 (MIT, TypeScript) converts MathJax and KaTeX to MathML with the LaTeX attached.
- [Readability](https://github.com/mozilla/readability) 0.6.0 (Apache-2.0) is the established alternative. It does not sanitize, and recommends DOMPurify for untrusted input.
- Trafilatura 2.4 (Python, Apache-2.0) leads [its own benchmark](https://trafilatura.readthedocs.io/en/latest/evaluation.html) at 0.926 F-score, on mostly news and blog pages. Its source [lists `math` among elements to remove](https://github.com/adbar/trafilatura/blob/master/trafilatura/settings.py).

## Benchmarks and who runs them

- [OmniDocBench](https://github.com/opendatalab/OmniDocBench) comes from MinerU's own organisation. Formula scores (v1.6 table): PaddleOCR-VL-1.8 98.3, Gemini 3 Flash 95.2, Mistral OCR 89.9 (version not given), Marker 1.8.2 85.2, MinerU pipeline 3.4 83.1. The local pipeline versions listed are older than today's.
- [olmOCR-bench](https://github.com/allenai/olmocr/blob/main/olmocr/bench/README.md) is by Ai2, which makes olmOCR. Its table also lists old versions.
- Marker's comparison ran Docling [on default options](https://github.com/datalab-to/marker/blob/master/benchmarks/competitors/docling_infer.py), so without formula reading. Its low Docling maths scores say little.

## Not verified

- Quality on real textbooks. A trial of about 20 pages (digital, scanned, two-column, non-TeX maths) through LiteParse, MinerU `basic`, Docling and one vision model would settle more than these benchmarks.
- LiteParse's maths score without the restricted weights. The [published no-model score of 0.0](https://github.com/run-llama/liteparse) is for 2.14.4, from September, and the maths code's history starts in November.
- CPU speed for PaddleOCR-VL and dots.ocr, memory use for LiteParse and Marker, and CPU image sizes for anything but Docling.
- Whether any vision model returns usable boxes.
- How the licence terms apply to this project. This is a reading of the texts, not legal advice.
