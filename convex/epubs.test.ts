// @vitest-environment node
// Sources that are EPUBs, from adding the file to the Citation that opens the book's own page.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { definition, parts } from "../tests/chapterBook";
import { makeEpub, PNG } from "../tests/epub";
import type { EpubParts } from "../tests/epub";
import { finds as looksUp, judged } from "../tests/fakeModel";
import { chaptersAt, textApp } from "../tests/textApp";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const GROUPS = "<h1>Groups</h1><p>A group is a set with an operation.</p>";
const RINGS = "<h1>Rings</h1><p>A ring has two operations.</p>";

/** Starts a Project from a book, and waits until it has been read. */
async function startFrom(book: EpubParts, ...chapters: number[]) {
  const app = textApp();
  app.answerWith(chaptersAt(...chapters));
  const { project, source } = await app.start(makeEpub(book), "book_1.epub");
  const read = await app.read(project);
  return { ...app, project, source, read };
}
type App = Awaited<ReturnType<typeof startFrom>>;

/** The book's own pages, as the panel gets them. */
async function pagesOf({ learner, t }: Pick<App, "learner" | "t">, source: Id<"sources">) {
  const pages = await learner.query(api.textBook.bookPages, { source });
  return await Promise.all(
    pages.map(async ({ first, last }) => {
      const url = await learner.query(api.textBook.bookPageUrl, { source, first });
      const files = await t.run(async ({ db, storage }) => {
        const all = await db.system.query("_storage").collect();
        return await Promise.all(all.map(async ({ _id }) => [await storage.getUrl(_id), await (await storage.get(_id))!.text()] as const));
      });
      return { first, last, html: files.find(([one]) => one === url)![1] };
    }),
  );
}

/** What the model gets of a page with this in it, and the page that the Learner sees. */
async function readingOf(body: string, more: Partial<EpubParts> = {}) {
  const app = await startFrom({ pages: { "one.xhtml": body }, ...more });
  expect(app.read).toMatchObject({ status: "ready" });
  return { text: await app.shown(app.source), page: (await pagesOf(app, app.source))[0]!.html };
}

describe("adding an EPUB", () => {
  test("names the Source and its Project by the book's title", async () => {
    const { learner, read } = await startFrom({ title: "Groups &amp;\n  Rings", pages: { "one.xhtml": GROUPS } });
    expect(read).toMatchObject({ kind: "epub", name: "Groups & Rings", status: "ready" });
    expect(await learner.query(api.projects.list, {})).toMatchObject([{ name: "Groups & Rings" }]);
  });

  test("leaves a Project the name that the Learner gave it", async () => {
    const app = textApp();
    app.answerWith(chaptersAt());
    const { project } = await app.start(makeEpub({ pages: { "one.xhtml": GROUPS } }), "book.epub");
    await app.learner.mutation(api.projects.rename, { project, name: "Mine" });
    expect(await app.read(project)).toMatchObject({ name: "A First Book of Groups" });
    expect(await app.learner.query(api.projects.list, {})).toMatchObject([{ name: "Mine" }]);
  });

  test("leaves the name of a Project that only happens to be called like the file", async () => {
    const app = textApp();
    app.answerWith(chaptersAt());
    const { project } = await app.start("# Notes\n\nSome notes.", "Algebra.md");
    await app.add(project, makeEpub({ pages: { "one.xhtml": GROUPS } }), "Algebra.epub");
    await app.read(project);
    expect((await app.learner.query(api.sources.list, { project })).map(({ name }) => name)).toEqual(["Algebra", "A First Book of Groups"]);
    expect(await app.learner.query(api.projects.list, {})).toMatchObject([{ name: "Algebra" }]);
  });

  test.each([2, 3] as const)("its own list of contents gives the Chapters and sections, also in EPUB %s", async (version) => {
    const app = await startFrom(
      {
        version,
        pages: { "a.xhtml": `${GROUPS}<h2 id="o">Of orders</h2><p>The order divides.</p>`, "b c.xhtml": RINGS },
        contents: [["Preface", "a.xhtml"], ["1. Groups", "a.xhtml", [["1.1 Orders", "a.xhtml#o"]]], ["2. Rings", "b%20c.xhtml"]],
      },
      1,
      3,
    );
    const chapters = await app.chapters(app.source);
    expect(chapters.map(({ title }) => title)).toEqual(["1. Groups", "2. Rings"]);
    const contents = await app.learner.query(api.textBook.contents, { source: app.source });
    expect(contents[0]!.headings.map(({ title }) => title)).toContain("1.1 Orders");
    const [first, second] = await pagesOf(app, app.source);
    expect(contents[1]!.piece).toBe(second!.first);
    // So that the panel finds the place by the title in the list.
    expect(first!.html).toMatch(/<h2[^>]* data-title="1\.1 Orders"/);
  });

  test("without a list, its headings give them", async () => {
    const app = await startFrom({ pages: { "a.xhtml": GROUPS, "b.xhtml": RINGS } }, 0, 1);
    expect((await app.chapters(app.source)).map(({ title }) => title)).toEqual(["Groups", "Rings"]);
  });
});

const encrypted = (method: string) => ({
  "META-INF/encryption.xml": `<encryption xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="${method}"/></enc:EncryptedData></encryption>`,
});
const whole = makeEpub({ pages: { "one.xhtml": GROUPS } });
/** A book that says of its first page that it unpacks to so many bytes. */
function claiming(size: number) {
  const bytes = Buffer.from(makeEpub({ pages: { "one.xhtml": GROUPS } }));
  const at = bytes.lastIndexOf("OPS/one.xhtml") - 46;
  bytes.writeUInt32LE(size, at + 24);
  return new Uint8Array(bytes);
}

describe("a file is refused with the reason", () => {
  test.each([
    ["that is copy-protected", makeEpub({ pages: { "one.xhtml": GROUPS }, files: encrypted("http://www.w3.org/2001/04/xmlenc#aes128-cbc") }), /copy-protected/],
    ["that is cut off", whole.slice(0, whole.length - 100), /damaged/],
    ["that isn't an archive", new TextEncoder().encode("Only some notes."), /damaged/],
    ["with no list of its pages", makeEpub({ pages: { "one.xhtml": GROUPS }, files: { "OPS/book.opf": "<package/>" } }), /damaged/],
    ["with nothing to read", makeEpub({ pages: { "one.xhtml": "<p> </p>" } }), /no text/],
    ["that unpacks to far too much", makeEpub({ pages: { "one.xhtml": " ".repeat(60_000_001) } }), /unpacks to more/],
    ["that says so of itself", claiming(4_000_000_000), /damaged/],
    ["whose pages are far too full", makeEpub({ pages: { "one.xhtml": "<b>a</b>".repeat(300_001) } }), /unpacks to more/],
    ["whose list of pages is far too long", makeEpub({ pages: { "one.xhtml": GROUPS }, files: { "OPS/book.opf": `<package>${"<a/>".repeat(300_001)}</package>` } }), /unpacks to more/],
    ["whose list of contents is far too long", makeEpub({ pages: { "one.xhtml": GROUPS }, contents: [], files: { "OPS/nav.xhtml": `<nav><ol>${"<li/>".repeat(300_001)}</ol></nav>` } }), /unpacks to more/],
  ])("one %s", async (_name, bytes, why) => {
    const app = textApp();
    const { project } = await app.start(bytes, "book.epub");
    expect(await app.read(project)).toMatchObject({ status: "failed", problem: expect.stringMatching(why) });
  });
});

// Each of these takes many seconds if some part of it is gone over again for every other.
test.each([
  ["empty places that are linked to", Array.from({ length: 6000 }, (_, i) => `<a href="#i${i}">.</a><div id="i${i}"></div>`).join("")],
  ["a name without an end", `<${"a".repeat(200_000)}`],
  ["drawings without an end", "<svg>".repeat(50_000)],
  ["an address full of signs", `<a href="${"#".repeat(200_000)}`],
])("a small file with %s doesn't hold up the app", async (_name, body) => {
  const app = textApp();
  app.answerWith(chaptersAt());
  const { project } = await app.start(makeEpub({ pages: { "one.xhtml": GROUPS, "two.xhtml": body } }), "book.epub");
  expect((await app.read(project)).status).toMatch(/ready|failed/);
});

test("fonts that are kept from being taken out don't make a book copy-protected", async () => {
  const { text } = await readingOf(GROUPS, { files: encrypted("http://www.idpf.org/2008/embedding") });
  expect(text).toContain("A group is a set");
});

test("a file that says less than it unpacks to gives no more than it said", async () => {
  const app = textApp();
  app.answerWith(chaptersAt());
  const { project, source } = await app.start(claiming(280), "book.epub");
  expect(await app.read(project)).toMatchObject({ status: "ready" });
  expect((await app.shown(source)).length).toBeLessThan(280);
});

test("names that lead outside the book lead nowhere", async () => {
  const { text, page } = await readingOf(
    `${GROUPS}<p><img src="../../../etc/passwd" alt="Secrets"/> <img src="/etc/hosts" alt="Hosts"/> <a href="../../../../etc/passwd">there</a></p>`,
    { files: { "../../../etc/passwd": "root", "/etc/hosts": "me", "__proto__/a.png": PNG } },
  );
  expect(text).toContain("[Picture: Secrets] [Picture: Hosts] there");
  expect(page).not.toMatch(/root|etc|<a|<img/);
});

describe("the book's own page", () => {
  test("has its pictures, tables and drawings in it", async () => {
    const { text, page } = await readingOf(
      `<p>See <img src="pics/a%20square.png" alt="A square"/>.</p><table><tr><th>a</th><td>1</td></tr></table>
       <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9" aria-label="A line"><linearGradient id="g"/><path d="M0 0L9 9"/></svg>
       <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><title>The cover</title><image xlink:href="pics/a%20square.png"/></svg>`,
      { files: { "OPS/pics/a square.png": PNG } },
    );
    expect(text).toContain("See [Picture: A square].");
    expect(text).toContain("| a | 1 |");
    expect(text).toContain("[Picture: A line]");
    expect(text).toContain("[Picture: The cover]");
    expect(page.match(/src="data:image\/png;base64,iVBOR/g)).toHaveLength(2);
    const drawing = /src="data:image\/svg\+xml;base64,([^"]+)"/.exec(page)![1]!;
    expect(atob(drawing)).toContain("<linearGradient");
  });

  test("keeps the text around a drawing, whatever is in the drawing or in a remark", async () => {
    const { text, page } = await readingOf(
      `<!-- <svg> --><p>One.</p><svg/><p>Two.</p><svg viewBox='0 0 9 9' aria-label='A "line"'><svg><path d="M0 0L9 9"/></svg><!-- </svg> --></svg><p>Three.</p><![CDATA[Four < five.]]>`,
    );
    expect(text).toMatch(/One\.\s+Two\.\s+\[Picture: A "line"\]\s+Three\.\s+Four .{0,5} five\./);
    expect(page.match(/<img/g)).toHaveLength(1);
  });

  test("has nothing in it that could run or load anything", async () => {
    const { page, text } = await readingOf(
      `<p onclick="steal()">One <a href="javascript:steal()">two</a> <a href="https://maths.example/three">three</a>.</p>
       <script>steal()</script><style>@import "http://evil.example/a.css"</style><p style="background: url(http://evil.example/b.png)">Four.</p>
       <img src="http://evil.example/c.png" alt="Five"/><iframe src="http://evil.example/d"/><form action="http://evil.example/"><input value="six"/></form>
       <audio src="http://evil.example/e"/><link rel="stylesheet" href="http://evil.example/f"/>`,
    );
    expect(page).not.toMatch(/steal|evil|<script|<form|<input|<iframe|<audio|style=/);
    expect(page).toContain('<a href="https://maths.example/three">three</a>');
    expect(text).toContain("[Picture: Five]");
  });

  test("leads on from a link to the place in the book", async () => {
    const app = await startFrom({
      pages: {
        "a.xhtml": '<h1>Groups</h1><p>See <a href="b.xhtml#two">the second</a>, <a href="b.xhtml">rings</a>, <a href="#here">here</a> or <a href="c.xhtml#x">nowhere</a>.</p><p><a id="here"/>Here.</p>',
        "b.xhtml": `<h1>Rings</h1><p>${"word ".repeat(700)}</p><div id="two"><p>Two of them.</p></div>`,
      },
    });
    const [first, second] = await pagesOf(app, app.source);
    const targets = Object.fromEntries([...first!.html.matchAll(/<a data-to="(\d+)(?: (\d+))?">([^<]*)</g)].map(([, piece, anchor, words]) => [words, { piece: Number(piece), anchor }]));
    expect(Object.keys(targets)).toEqual(["the second", "rings", "here"]);
    expect(targets.rings!.piece).toBe(second!.first);
    expect(second!.html).toContain(`<p data-anchor="${targets["the second"]!.anchor}">Two of them.`);
    expect(second!.html.split(`data-piece="${targets["the second"]!.piece}"`)[1]).toContain("Two of them.");
    expect(first!.html).toContain(`<p data-anchor="${targets.here!.anchor}">Here.`);
  });
});

describe("a formula", () => {
  const maths = (inside: string, attributes = "") => `<p>Take <m:math ${attributes}>${inside}</m:math> here.</p>`;
  const words = "<m:mi>S</m:mi>";
  test.each([
    ["in MathML", maths("<m:mfrac><m:mi>a</m:mi><m:mi>b</m:mi></m:mfrac>"), String.raw`$\frac{a}{b}$`],
    ["with its LaTeX beside it", maths(String.raw`<m:semantics>${words}<m:annotation encoding="application/x-tex">\mathcal S</m:annotation></m:semantics>`), String.raw`$\mathcal S$`],
    ["that is read out in words", maths("<m:msup><m:mi>x</m:mi><m:mn>2</m:mn></m:msup>", 'alttext="x squared"'), "$x^{2}$"],
    ["with other angle brackets", maths(`<m:mfenced open="〈" close="〉">${words}</m:mfenced>`), String.raw`$\left\langle S\right\rangle$`],
    ["with a mark over a letter", maths("<m:mover><m:mi>A</m:mi><m:mo>\u0302</m:mo></m:mover>"), String.raw`$\hat{A}$`],
    // The conversion fails at a sum that has only one part.
    ["that can't be converted", maths("<m:msup><m:mi>ℂ</m:mi></m:msup><m:mo>=</m:mo><m:mi>b</m:mi>"), "ℂ"],
    ["that is read out with a percent sign", maths("", 'alttext="5% k_j"'), String.raw`$\text{5\% k\_j}$`],
    ["that is read out in signs", maths("<m:msup><m:mi>x</m:mi><m:mn>2</m:mn></m:msup>", 'alttext="sum_(i=1)^n i"'), "$x^{2}$"],
    ["whose LaTeX is only a remark", maths(`<m:semantics>${words}<m:annotation encoding="application/x-tex">% none</m:annotation></m:semantics>`), "$S$"],
    ["with a sign that is a picture", maths('<m:mi><m:mglyph src="snake.png" alt="snake"/></m:mi>'), "snake"],
    ["with a dollar sign", maths("<m:mi>$</m:mi><m:mn>5</m:mn>"), String.raw`\textdollar`],
    ["that is a picture whose LaTeX can't be set", String.raw`<p>Take <img src="x.svg" alt="" data-tex="\(\oddcommand{x}\)"/> here.</p>`, String.raw`[Picture: \\(\\oddcommand{x}\\)]`],
    ["with angle brackets that can't be converted", maths(`<m:msup><m:mi>ℂ</m:mi></m:msup><m:mfenced open="〈" close="〉">${words}</m:mfenced>`), String.raw`\langle S`],
    ["that is read out with a sign that no text has", maths("", 'alttext="the ∑ of all"'), String.raw`$\text{the }∑\text{ of all}$`],
    ["that is a picture with its LaTeX", String.raw`<p>Take <img src="x.svg" alt="x squared" data-tex="\({x^2}\)"/> here.</p>`, "${x^2}$"],
    ["that is only a picture", '<p>Take <img src="x.svg" alt="x squared"/> here.</p>', "[Picture: x squared]"],
  ])("%s is readable for the model", async (_name, body, latex) => {
    const { text } = await readingOf(body);
    expect(text).toContain("Take ");
    expect(text).toContain(latex);
  });
});

test("a Citation names the nearest heading, and opens the book's page at the paragraph, also beside maths", async () => {
  const math = "<m:math><m:msub><m:mi>R</m:mi><m:mn>1</m:mn></m:msub></m:math>";
  const app = await startFrom({ pages: { "a.xhtml": GROUPS, "b.xhtml": `<h1>Ideals of Z</h1><p>An ideal <b>absorbs</b> products from ${math}, on both sides.</p>` } });
  await app.chapters(app.source);
  app.answerWith([looksUp({ search: ["ideal absorbs"] })], (request) => {
    const [, n] = /<passage page="(\d+)"/.exec(request.messages.at(-1)!.text)!;
    return [judged("asks_fact"), `It does [p. ${n} "absorbs products from $R_{1}$, on both sides"].`];
  });
  const thread = await app.learner.mutation(api.threads.start, { project: app.project, text: "What is an ideal?" });
  const { shown, citations } = await app.replyIn(thread);
  expect(shown.replaceAll("\u2063", "")).toBe("It does (Ideals of Z).");
  const { page: n, found } = citations![0]!;
  expect(found).toBe(true);
  const page = (await pagesOf(app, app.source)).find(({ first, last }) => first <= n && n <= last)!;
  expect(page.html.split(`data-piece="${n}"`)[1]).toContain("absorbs");
});

test("starting a Chapter finds its Concepts", async () => {
  const app = await startFrom({ pages: { "a.xhtml": GROUPS } });
  const [chapter] = await app.chapters(app.source);
  const group = { ...definition, name: "Groups", section: "s1", pages: [], quote: "a set with an operation" };
  app.answerWith([JSON.stringify({ matched: [], concepts: [group], links: [], earlier: [], relied_on: [] })], parts(["what it is", "why it matters"]));
  const thread = await app.learner.mutation(api.chapters.start, { chapter: chapter!._id });
  await app.reaches(thread, "found");
  expect(await app.learner.query(api.concepts.list, { project: app.project })).toMatchObject([{ name: "Groups" }]);
});

/** What is in every file that the app keeps. */
const filesOf = ({ t }: Pick<App, "t">) =>
  t.run(async ({ db, storage }) => await Promise.all((await db.system.query("_storage").collect()).map(async ({ _id }) => await (await storage.get(_id))!.arrayBuffer())));

test("the original can be downloaded, and nothing of the book is left once it is removed", async () => {
  const bytes = makeEpub({ pages: { "a.xhtml": GROUPS, "b.xhtml": RINGS } });
  const app = textApp();
  app.answerWith(chaptersAt());
  const { project, source } = await app.start(bytes, "book.epub");
  await app.read(project);
  const url = await app.learner.query(api.sources.fileUrl, { source });
  const original = await app.t.run(async ({ db, storage }) => {
    for (const { _id } of await db.system.query("_storage").collect()) if ((await storage.getUrl(_id)) === url) return await (await storage.get(_id))!.arrayBuffer();
    return null;
  });
  expect(new Uint8Array(original!)).toEqual(bytes);
  await app.learner.mutation(api.sources.remove, { source });
  await app.t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await filesOf(app)).toEqual([]);
});

test("another file can take the place of one that was refused, which is then gone", async () => {
  const app = textApp();
  app.answerWith(chaptersAt());
  const damaged = whole.slice(0, whole.length - 100);
  const { project, source } = await app.start(damaged, "book.epub");
  expect(await app.read(project)).toMatchObject({ status: "failed" });
  await app.learner.mutation(api.sources.tryAgain, { source, replacement: { file: await app.stored(whole), fileName: "other.epub" } });
  expect(await app.read(project)).toMatchObject({ name: "A First Book of Groups", status: "ready" });
  expect(await app.learner.query(api.projects.list, {})).toMatchObject([{ name: "A First Book of Groups" }]);
  expect((await filesOf(app)).some((file) => file.byteLength === damaged.length)).toBe(false);
});
