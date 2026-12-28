// @vitest-environment node
// Sources that are Markdown or plain text, from adding the file to the Citation that opens it.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { definition, learnerApp, parts } from "../tests/chapterBook";
import type { Reply } from "../tests/chapterBook";
import { asks, finds as looksUp, judged } from "../tests/fakeModel";
import { makePdf, numberedWords, prose } from "../tests/pdf";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ModelRequest } from "./model";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const chaptersAt = (...entries: number[]): Reply => [
  JSON.stringify({ entries: entries.map((n) => ({ n, kind: "chapter" })) }),
];

/** A Learner who adds texts. */
function app() {
  const app = learnerApp();
  const stored = (content: string | Uint8Array<ArrayBuffer>) => app.t.run((ctx) => ctx.storage.store(new Blob([content])));
  const { learner } = app;
  return {
    ...app,
    stored,
    async start(content: string | Uint8Array<ArrayBuffer>, fileName = "Notes.md") {
      return await learner.mutation(api.projects.create, { file: await stored(content), fileName });
    },
    async add(project: Id<"projects">, content: string | Uint8Array<ArrayBuffer>, fileName: string) {
      return await learner.mutation(api.sources.add, { project, file: await stored(content), fileName });
    },
    /** The Project's first Source, once it has been read or refused. */
    async read(project: Id<"projects">) {
      const sources = await app.until(
        () => learner.query(api.sources.list, { project }),
        (sources) => sources.every(({ status }) => status === "ready" || status === "failed"),
      );
      return sources[0]!;
    },
    async chapters(source: Id<"sources">) {
      const { chapters } = await app.until(
        () => learner.query(api.chapters.list, { source }),
        ({ state }) => state === "found",
      );
      return chapters;
    },
    /** The tutor's last reply, once it is written. */
    async replyIn(thread: Id<"threads">) {
      const read = async () => {
        const paginationOpts = { numItems: 10, cursor: null };
        return (await learner.query(api.messages.list, { thread, paginationOpts })).page[0]!;
      };
      return await app.until(read, ({ role, status, startsAgain }) => role === "tutor" && status !== "writing" && !startsAgain);
    },
    /** All that the book panel shows of a text. */
    async shown(source: Id<"sources">) {
      const pieces = await learner.query(api.textBook.pieces, { source, first: 1, last: 40 });
      return pieces.map(({ text }) => text).join("\n\n");
    },
  };
}

/** Adds a text, and returns what the book panel shows of it. */
async function shownOf(content: string | Uint8Array<ArrayBuffer>, fileName?: string) {
  const learner = app();
  learner.answerWith(chaptersAt());
  const { project, source } = await learner.start(content, fileName);
  expect(await learner.read(project)).toMatchObject({ status: "ready" });
  return await learner.shown(source);
}

describe("adding a text", () => {
  test.each([
    ["Group_Theory.md", "markdown"],
    ["Group_Theory.Markdown", "markdown"],
    ["Group_Theory.TXT", "text"],
  ])("%s starts a Project named after it, and is read", async (fileName, kind) => {
    const learner = app();
    learner.answerWith(chaptersAt());
    const { project, source } = await learner.start("A group is a set with an operation.", fileName);

    expect(await learner.learner.query(api.projects.list, {})).toMatchObject([{ name: "Group Theory" }]);
    expect(await learner.read(project)).toMatchObject({ _id: source, name: "Group Theory", kind, status: "ready" });
    expect(await learner.shown(source)).toBe("A group is a set with an operation.");
  });

  test("stands beside a PDF in the same Project", async () => {
    const learner = app();
    const { project } = await learner.withBook();
    await learner.add(project, "Some notes.", "Notes.txt");
    await learner.read(project);
    const sources = await learner.learner.query(api.sources.list, { project });
    expect(sources).toMatchObject([
      { name: "Algebra", kind: "pdf" },
      { name: "Notes", kind: "text" },
    ]);
  });
});

const latin1 = (text: string) => Uint8Array.from(text, (sign) => sign.charCodeAt(0));
const utf16 = (text: string) => new Uint8Array(new Uint16Array(Array.from(text, (sign) => sign.charCodeAt(0))).buffer);

describe("a text's letters are read rightly", () => {
  const text = "Die Lösung für x: “schön” – naïve Größe.";
  test.each([
    ["UTF-8 without a mark", new TextEncoder().encode(text)],
    ["UTF-8 with its mark", new TextEncoder().encode(`\uFEFF${text}`)],
    ["UTF-16 with its mark", utf16(`\uFEFF${text}`)],
    ["UTF-16 without it", utf16(text)],
    ["Windows' own encoding", latin1(text.replace("“", "\u0093").replace("”", "\u0094").replace("–", "\u0096"))],
  ])("from %s", async (_encoding, bytes) => {
    expect(await shownOf(bytes, "Notes.txt")).toBe(text);
  });

  test("whatever ends its lines", async () => {
    expect(await shownOf("# One\r\n\r\nFirst.\r\n\r\n# Two\r\rSecond.")).toBe("# One\n\nFirst.\n\n# Two\n\nSecond.");
  });
});

test.each([
  ["that is empty", "", /no text/],
  ["with only spaces", " \n\n\t ", /no text/],
  ["with only a remark that nobody sees", "<!-- to do -->", /no text/],
  ["that is a picture", latin1("\u0089PNG\r\n\u001a\n\u0000\u0000\u0000\rIHDR"), /isn't text/],
  ["in an encoding that can't be told", latin1("\u00cf\u00f0\u00e8\u00e2\u00e5\u00f2, \u00ec\u00e8\u00f0"), /UTF-8/],
  ["in one that is mostly read rightly", latin1("Ka\u00bfda grupa ma element neutralny."), /UTF-8/],
  ["with words in one", latin1("Let G be a \u00e3\u00f0\u00f3\u00ef\u00ef\u00e0, so that ab is in G."), /UTF-8/],
  ["that is far too long", "word ".repeat(400_001), /larger than 2 MB/],
  ["with quotes in quotes without end", "> ".repeat(5000) + "So.", /nested too deeply/],
])("a text %s is refused with the reason, and another can take its place", async (_name, content, why) => {
  const learner = app();
  learner.answerWith(chaptersAt());
  const { project, source } = await learner.start(content);
  expect(await learner.read(project)).toMatchObject({ status: "failed", problem: expect.stringMatching(why) });

  const replacement = { file: await learner.stored("A group is a set."), fileName: "Better.txt" };
  await learner.learner.mutation(api.sources.tryAgain, { source, replacement });
  expect(await learner.read(project)).toMatchObject({ name: "Better", kind: "text", status: "ready" });
});

describe("the book panel shows", () => {
  test.each([
    ["no properties from the top of a note", "---\ntitle: Groups\ntags: [a]\n---\n\nA set.", "A set."],
    ["an underlined heading like any other", "Groups\n======\n\nA set.", "# Groups\n\nA set."],
    ["a picture as its description", "See ![A square](https://example.com/x.png).", "See [Picture: A square]."],
    ["a picture in HTML too", '<img src="https://example.com/x.png" alt="A square">', "[Picture: A square]"],
    ["a picture without a description", "![](x.png)", "[Picture]"],
    ["the words of a link", "See [the *notes*](https://example.com) and [these][1].\n\n[1]: https://example.com", "See the *notes* and these."],
    ["the words of a link between notes", "See [[Groups|a group]] and [[Rings]]. ![[square.png]]", "See a group and Rings. [Picture: square.png]"],
    ["a footnote where it stands", "A set[^1].\n\n[^1]: Not empty.", "A set<sup>1</sup>.\n\n<sup>1</sup> Not empty."],
    ["no script", "One.\n\n<script>alert(1)</script>\n\nTwo <script>alert(2)</script>here.", "One.\n\nTwo here."],
    ["what HTML holds, without its tags", '<div class="note">\n<h2>Groups</h2>\n<p>A <b>set</b> x<sup>2</sup>.</p>\n</div>', "## Groups\n\nA set x<sup>2</sup>."],
    ["Markdown inside HTML", "<details><summary>Proof</summary>\n[Here](https://example.com) it is.</details>", "Proof\n\nHere it is."],
    ["types in angle brackets", "A List<T> of things.", "A List<T> of things."],
    ["formulas in dollar signs", String.raw`So \(x^2\) costs $5.`, String.raw`So $x^2$ costs \$5.`],
    ["code as it is", "```js\n# <b>no</b> [link](x)\n```", "```js\n# <b>no</b> [link](x)\n```"],
    ["indented code as code", "So:\n\n    # run\n    make", "So:\n\n```\n# run\nmake\n```"],
    ["dollar signs in indented code", "So:\n\n    echo $1 \\(x\\)", "So:\n\n```\necho $1 \\(x\\)\n```"],
    ["a table", "| a | b |\n|---|---|\n| 1 | [2](x) |", "| a | b |\n|---|---|\n| 1 | 2 |"],
  ])("%s", async (_what, written, shown) => {
    expect(await shownOf(written)).toBe(shown);
  });

  test.each([
    ["its own line breaks", "Roses\nViolets", "Roses  \nViolets"],
    ["lines that were broken to fit as one paragraph", `${"word ".repeat(12)}\nand more.`, `${"word ".repeat(12).trim()}\nand more.`],
    ["columns as they stand", "Name     Age\nAnna     12", "```\nName     Age\nAnna     12\n```"],
    ["an indented line as text", "One.\n\n        Two.", "One.\n\nTwo."],
    ["a numbered list of addresses", "See [1].\n\n[1]: https://example.com/a", "See [1].\n\n\\[1]: https://example.com/a"],
    ["tags as text", "Use <b>bold</b>.", "Use <b>bold</b>."],
  ])("of plain text %s", async (_what, written, shown) => {
    expect(await shownOf(written, "Notes.txt")).toBe(shown);
  });

  test("every word of a text whose paragraphs, code, lists and tables are very long", async () => {
    const words = (name: string) => numberedWords(900, name);
    const text = [
      words("prose").join(" "),
      ["```", ...words("code"), "```"].join("\n"),
      words("item").map((word) => `- ${word}`).join("\n"),
      ["| n |", "|---|", ...words("row").map((word) => `| ${word} |`)].join("\n"),
    ].join("\n\n");
    const shown = await shownOf(text);
    for (const name of ["prose", "code", "item", "row"]) {
      expect(shown.match(new RegExp(`${name}\\d+`, "g"))).toEqual(words(name));
    }
    // Each piece of the code and of the table can be shown by itself.
    expect((shown.match(/^```$/gm) ?? []).length % 2).toBe(0);
    expect(shown.match(/^\| n \|$/gm)!.length).toBeGreaterThan(1);
  });
});

const paragraph = (name: string, count = 60) => `${numberedWords(count, name).join(" ")}.`;
const NOTES = `# Algebra notes

${paragraph("intro")}

## Groups

${paragraph("group")}

### Subgroups

${paragraph("subgroup", 300)}

\`\`\`sh
# not a heading
\`\`\`

## Rings

${paragraph("ring")}

### Ideals of $\\mathbb{Z}$

An **ideal** absorbs products from the whole ring. ${paragraph("ideal")}
`;

describe("the Chapters of a text", () => {
  test("come from its headings, and have no pages", async () => {
    const learner = app();
    const requests: string[] = [];
    learner.answerWith((request) => {
      requests.push(request.messages[0]!.text);
      return chaptersAt(1, 3) as string[];
    });
    const { source } = await learner.start(NOTES);

    const chapters = await learner.chapters(source);
    expect(chapters.map(({ title, first, last }) => [title, first, last])).toEqual([
      ["Groups", undefined, undefined],
      ["Rings", undefined, undefined],
    ]);
    expect(requests[0]).not.toContain("not a heading");
    expect(await learner.learner.query(api.textBook.contents, { source })).toMatchObject([
      { title: "Groups", headings: [{ title: "Subgroups" }] },
      { title: "Rings", headings: [{ title: "Ideals of Z" }] },
    ]);
  });

  test("are one, found without a model, if it has no headings", async () => {
    const learner = app();
    learner.answerWith([{ refuse: true }]);
    const { source } = await learner.start(paragraph("word"));
    expect(await learner.chapters(source)).toMatchObject([{ title: "Notes", kind: "chapter" }]);
  });

  test("are several if it is long, and are named after it", async () => {
    const learner = app();
    learner.answerWith([{ refuse: true }]);
    const long = Array.from({ length: 900 }, (_, i) => paragraph(`p${i}w`, 40)).join("\n\n");
    const { source } = await learner.start(long);
    const titles = (await learner.chapters(source)).map(({ title }) => title);
    expect(titles.length).toBeGreaterThan(1);
    expect(titles[0]).toBe(`Notes (1 of ${titles.length})`);
  });
});

/** Notes with their two Chapters, of which the second has been started. */
async function started(notes = NOTES) {
  const learner = app();
  const requests: ModelRequest[] = [];
  const noting = (reply: Reply): Reply => (request) => {
    requests.push(request);
    return typeof reply === "function" ? reply(request) : reply;
  };
  learner.answerWith(noting(chaptersAt(1, 3)));
  const { project, source } = await learner.start(notes);
  const [, rings] = await learner.chapters(source);
  const ideal = { ...definition, name: "Ideals", section: "Ideals of Z", pages: [], quote: "absorbs products from the whole ring" };
  learner.answerWith(
    noting((request) => {
      const id = /^(s\d+): .*Ideals of Z/m.exec(request.messages[0]!.text)![1];
      return [JSON.stringify({ matched: [], concepts: [{ ...ideal, section: id }], links: [], earlier: [], relied_on: [] })];
    }),
    noting(parts(["what it is", "why it matters"])),
  );
  const thread = await learner.learner.mutation(api.chapters.start, { chapter: rings!._id });
  await learner.reaches(thread, "found");
  const says = async (text: string, ...replies: Reply[]) => {
    learner.answerWith(...replies.map(noting));
    await learner.learner.mutation(api.messages.send, { thread, text });
    return await learner.replyIn(thread);
  };
  return { ...learner, project, source, thread, rings: rings!, requests, says };
}

/** What a reply shows, without the unseen signs around a heading. */
const seen = (shown: string) => shown.replaceAll("\u2063", "");

/** The number that the tutor knows the place with these words by. */
function numberOf(request: ModelRequest, words: string) {
  const text = request.messages.map(({ text }) => text).join("\n");
  const page = [...text.matchAll(/<page (?:source="S\d+" )?n="(\d+)"[^>]*>\n([\s\S]*?)\n<\/page>/g)];
  return page.find(([, , inside]) => inside!.includes(words))![1]!;
}

/** Goes on to the Concept, whose place in the text the tutor is then given. */
const toIdeals: Reply = [looksUp({ concept: "Ideals" })];

const citesIdeal: Reply = (request) => [
  judged("other"),
  `An ideal absorbs products [p. ${numberOf(request, "absorbs products")} "absorbs products from the whole ring"].`,
  asks(1, "What is an ideal?"),
];

describe("being tutored from a text", () => {
  test("a Citation names the nearest heading, and opens the text there", async () => {
    const learner = await started();
    const { shown, citations } = await learner.says("Hi", toIdeals, citesIdeal);
    expect(seen(shown)).toBe("An ideal absorbs products (Ideals of Z).");

    const [{ source, page: n, words, found }] = citations as [NonNullable<typeof citations>[number]];
    expect(found).toBe(true);
    expect(await learner.learner.query(api.pages.text, { source, n, words })).toMatchObject({
      book: "Notes",
      heading: "Ideals of Z",
      state: "read",
      cited: { words: "absorbs products from the whole ring" },
    });
  });

  test("a Citation is corrected, kept without a place, or removed as for a PDF", async () => {
    const learner = await started();
    const { shown, citations } = await learner.says("Hi", toIdeals, (request) => {
      const n = numberOf(request, "absorbs products");
      return [
        judged("other"),
        `One [p. 99 "absorbs products from the whole ring"]. Two [p. ${n} "these words are not there"]. Three [p. 99 "words that are nowhere either"].`,
      ];
    });
    expect(seen(shown)).toMatch(/^One \(Ideals of Z\)\. Two \([^)]+\)\. Three\.$/);
    expect(citations!.map(({ found }) => found)).toEqual([true, false]);
  });

  test("no vision model is asked to read it", async () => {
    const learner = await started();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(learner.requests.map(({ job }) => job)).not.toContain("reading");
    const { learner: page, source, rings } = learner;
    expect(await page.query(api.pages.reading, { source })).toEqual({ progress: null, mayHaveErrors: [] });
    expect(await page.query(api.pages.again, { source, n: 1 })).toBeNull();
    expect((await page.query(api.wholeBook.get, { source })).pages).toEqual({ left: 0, progress: null });
    await expect(page.mutation(api.pages.readAgain, { source, n: 1, stronger: false })).rejects.toThrow(/no pages/);
    await expect(page.mutation(api.chapters.readAgain, { chapter: rings._id, stronger: false })).rejects.toThrow(/no pages/);
    await expect(page.mutation(api.wholeBook.readPages, { source })).rejects.toThrow(/no pages/);
  });

  test("a search finds what another Chapter of it says", async () => {
    const learner = await started();
    const { shown } = await learner.says("What about subgroups?", [looksUp({ search: ["subgroup7"] })], (request) => {
      const [, n] = /<passage page="(\d+)" heading="[^"]+">\n[^<]*subgroup7 /.exec(request.messages.at(-1)!.text)!;
      return [judged("asks_fact"), `Here [p. ${n} "subgroup7 subgroup8 subgroup9 subgroup10"].`];
    });
    expect(seen(shown)).toBe("Here (Subgroups).");
  });

  test("a search finds a note of a few words, and its lines are quoted whole after code", async () => {
    const learner = await started(`${NOTES}\n# Unit\n\nAn invertible element.\n\n# Orders\n\n\`\`\`py\nprint("one. Two. Three.")\n\`\`\`\n\nThe order divides six.`);
    const { shown, citations } = await learner.says("What is a unit?", [looksUp({ search: ["invertible", "order divides"] })], (request) => {
      const said = request.messages.at(-1)!.text;
      const n = (words: string) => new RegExp(`<passage page="(\\d+)"[^>]*>\\n[^<]*${words}`).exec(said)![1];
      return [
        judged("asks_fact"),
        `One [p. ${n("invertible")} "An invertible element"]. Two [p. ${n("order divides")} "The order divides six"].`,
      ];
    });
    expect(seen(shown)).toBe("One (Unit). Two (Orders).");
    const { source, page: at, words } = citations![1]!;
    const { cited } = (await learner.learner.query(api.pages.text, { source, n: at, words }))!;
    // Not from inside the code, whose end would then begin some more.
    expect(cited!.quote).toBe('# Orders\n\n```py\nprint("one. Two. Three.")\n```\n\nThe order divides six.');
  });

  test("a text without headings is cited by its Chapter", async () => {
    const learner = app();
    learner.answerWith([{ refuse: true }]);
    const { project } = await learner.start(paragraph("word"), "My notes.txt");
    await learner.read(project);
    learner.answerWith([looksUp({ search: ["word3"] })], [judged("asks_fact"), 'So [p. 1 "word3 word4 word5 word6"].']);
    const thread = await learner.learner.mutation(api.threads.start, { project, text: "What is it?" });
    const { shown } = await learner.replyIn(thread);
    expect(seen(shown)).toBe("So (My notes).");
  });

  test("beside a PDF, each Citation has its own form, and a page that is named is the PDF's", async () => {
    const learner = await started();
    const file = await learner.stored(makePdf([prose(["A", "field", "is", "a", "ring", "with", "inverses."])]));
    learner.answerWith(chaptersAt());
    const fields = await learner.learner.mutation(api.sources.add, { project: learner.project, file, fileName: "Fields.pdf" });
    // Until then, the replies below could go to the search for its Chapters.
    await learner.chapters(fields);
    await learner.says("Hi", toIdeals, citesIdeal);
    const { shown } = await learner.says("And page 1?", [looksUp({ pages: ["1"] })], (request) => {
      const n = numberOf(request, "absorbs products");
      return [
        judged("asks_fact"),
        `A field [S2 p. 1 "is a ring with inverses"] and an ideal [S1 p. ${n} "absorbs products from the whole ring"].`,
      ];
    });
    expect(seen(shown)).toBe("A field (p. 1) and an ideal (Ideals of Z).");
  });
});

test("only the Learner can read a text", async () => {
  const { t, source } = await started();
  await expect(t.query(api.textBook.contents, { source })).rejects.toThrow(/sign/i);
  await expect(t.query(api.textBook.pieces, { source, first: 1, last: 1 })).rejects.toThrow(/sign/i);
});
