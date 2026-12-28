// @vitest-environment node
// Sources that are web pages, from the address to the Citation that opens the saved copy.
import { ConvexError } from "convex/values";
import type { ServerResponse } from "node:http";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { learnerApp } from "../tests/chapterBook";
import { finds as looksUp, judged } from "../tests/fakeModel";
import { articlePage, openSite, PUBLIC, redirectTo } from "../tests/site";
import { chaptersAt, textApp } from "../tests/textApp";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

// The server answers in real time, however fast the tests turn the clock.
const { setTimeout: realTimeout } = globalThis;

let site: Awaited<ReturnType<typeof openSite>>;
async function open(...args: Parameters<typeof openSite>) {
  site = await openSite(...args);
  return site;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  site.close();
});

/** Why the app doesn't take an address, in the words that the Learner reads. */
async function refusalOf(address: string) {
  const refusal = await learnerApp()
    .learner.action(api.webPages.save, { address })
    .then(
      () => "It was taken.",
      (error: unknown) => (error instanceof ConvexError ? (error.data as { message: string }).message : String(error)),
    );
  return refusal;
}

const ARTICLE = articlePage("<h2>An example</h2><p>The even numbers in the whole ones.</p>");

describe("fetching a page", () => {
  test("says nothing about the Learner or the install", async () => {
    await open({ "/page?a=1": ARTICLE });
    await learnerApp().learner.action(api.webPages.save, { address: "http://me:secret@maths.example/page?a=1#part" });
    expect(site.requests.map(({ url }) => url)).toEqual(["/page?a=1"]);
    expect(site.requests[0]!.headers).toEqual({
      host: "maths.example",
      connection: "close",
      accept: expect.any(String),
      "accept-encoding": expect.any(String),
      "user-agent": "Mozilla/5.0",
    });
  });

  test.each([
    "http://127.0.0.1/",
    "http://localhost/",
    "http://10.1.2.3/",
    "http://172.16.0.1/",
    "http://192.168.1.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://100.100.100.100/",
    "http://0.0.0.0/",
    "http://255.255.255.255/",
    "http://224.0.0.1/",
    // Other ways to write 127.0.0.1.
    "http://2130706433/",
    "http://0177.0.0.1/",
    "http://0x7f.1/",
    "http://127.1/",
    "http://[::1]/",
    "http://[::]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[::ffff:7f00:1]/",
    "http://[::127.0.0.1]/",
    "http://[64:ff9b::7f00:1]/",
    "http://[2002:7f00:1::]/",
    // On the home network, or this computer's own.
    "http://[fe80::1]/",
    "http://[fd7a:115c:a1e0::53]/",
    "http://[fec0::1]/",
    "http://[ff02::1]/",
  ])("%s is blocked, also behind a name and after a redirect", async (address) => {
    const host = new URL(address).hostname.replaceAll(/[[\]]/g, "");
    await open({ "/on": redirectTo(address) }, { localhost: ["127.0.0.1"], "home.example": [host === "localhost" ? "::1" : host] });
    for (const one of [address, "http://home.example/", "http://maths.example/on"]) {
      expect(await refusalOf(one)).toMatch(/home network/);
    }
    // Only the one that redirects.
    expect(site.connectedTo).toHaveLength(1);
  });

  test("goes to the address that was checked, although the name leads elsewhere by then", async () => {
    await open({ "/": ARTICLE, "/on": redirectTo("http://turns.example/") }, { "turns.example": ["93.184.215.14", "127.0.0.1"] });
    expect(await refusalOf("http://turns.example/")).toBe("It was taken.");
    expect(site.connectedTo).toEqual(["93.184.215.14"]);
    // The next time that it is needed, it is checked again.
    expect(await refusalOf("http://maths.example/on")).toMatch(/home network/);
    expect(site.connectedTo).toEqual(["93.184.215.14", "93.184.215.14"]);
  });

  test.each(["ftp://maths.example/", "file:///etc/passwd", "javascript:alert(1)", "data:text/html,Hi", "not an address", ""])(
    "“%s” isn't fetched",
    async (address) => {
      await open({ "/on": redirectTo(address) });
      expect(await refusalOf(address)).toMatch(/http/);
      expect(site.connectedTo).toEqual([]);
    },
  );

  test("a redirect leads to no other kind of address either", async () => {
    await open({ "/on": redirectTo("file:///etc/passwd") });
    expect(await refusalOf("http://maths.example/on")).toMatch(/http/);
  });

  test("follows 5 redirects and no more", async () => {
    await open({
      "/0": redirectTo("/1"),
      "/1": redirectTo("/2"),
      "/2": redirectTo("http://other.example/3"),
      "/3": redirectTo("/4"),
      "/4": redirectTo("/5"),
      "/5": redirectTo("/page"),
      "/page": ARTICLE,
    });
    expect(await refusalOf("http://maths.example/1")).toBe("It was taken.");
    expect(await refusalOf("http://maths.example/0")).toMatch(/more than 5 times/);
  });

  const filler = (length: number) => ARTICLE + " ".repeat(length - ARTICLE.length);
  test.each([
    ["as it is", (text: string) => ({ body: text })],
    ["that says how large it is", (text: string) => ({ body: text, "Content-Length": String(Buffer.byteLength(text)) })],
    ["that is packed small", (text: string) => ({ body: gzipSync(text), "Content-Encoding": "gzip" })],
  ])("takes 20 MB and no more, of a page %s", async (_name, pack) => {
    const page = (length: number) => {
      const { body, ...headers } = pack(filler(length));
      return (_: unknown, response: ServerResponse) =>
        response.writeHead(200, { "Content-Type": "text/html", ...headers }).end(body);
    };
    await open({ "/most": page(20_000_000), "/more": page(20_000_001) });
    expect(await refusalOf("http://maths.example/most")).toBe("It was taken.");
    expect(await refusalOf("http://maths.example/more")).toMatch(/larger than 20 MB/);
  });

  test("gives up after 15 seconds without an answer, but not on a slow one", async () => {
    let asked = 0;
    await open({
      "/silent": () => {
        asked++;
      },
      "/stops": (_, response) => {
        asked++;
        response.writeHead(200, { "Content-Type": "text/html" }).write(ARTICLE.slice(0, 100));
      },
      "/slow": (_, response) => {
        response.writeHead(200, { "Content-Type": "text/html" });
        const parts = ARTICLE.match(/[^]{1,300}/g)!;
        const send = () => {
          const part = parts.shift();
          if (part === undefined) response.end();
          else {
            response.write(part);
            setTimeout(send, 10_000);
          }
        };
        send();
      },
    });
    /** How long the app waited, by a clock that the test turns. */
    const waited = async (address: string) => {
      const begun = Date.now();
      let outcome: string | undefined;
      void refusalOf(address).then((refusal) => (outcome = refusal));
      while (outcome === undefined) {
        await new Promise((resolve) => void realTimeout(resolve, 2));
        await vi.advanceTimersByTimeAsync(100);
      }
      return { outcome, seconds: Math.round((Date.now() - begun) / 1000) };
    };
    for (const path of ["silent", "stops"]) {
      const { outcome, seconds } = await waited(`http://maths.example/${path}`);
      expect(outcome).toMatch(/15 seconds/);
      expect(seconds).toBeGreaterThanOrEqual(15);
      expect(seconds).toBeLessThan(25);
    }
    expect(asked).toBe(2);
    const { outcome, seconds } = await waited("http://maths.example/slow");
    expect(outcome).toBe("It was taken.");
    expect(seconds).toBeGreaterThan(20);
  });
});

/** Starts a Project from the page at an address, and waits until it has been read. */
async function startFrom(address = "http://maths.example/page") {
  const app = textApp();
  app.answerWith(chaptersAt());
  const sent = await app.learner.action(api.webPages.save, { address });
  const { project, source } = await app.learner.mutation(api.projects.create, sent);
  const read = await app.read(project);
  expect(read).toMatchObject({ _id: source, status: "ready" });
  return { ...app, project, source, read, sent };
}

/** The file that the Learner downloads, and that a Backup holds. */
async function fileOf({ t }: Pick<ReturnType<typeof textApp>, "t">, source: Id<"sources">) {
  return await t.run(async ({ db, storage }) => (await storage.get((await db.get(source))!.file))!.text());
}

/** What the model gets of an article with this in it, and the copy that the Learner sees. */
async function savedOf(article: string, pages: Parameters<typeof openSite>[0] = {}, head = "") {
  await open({ "/page": articlePage(article).replace("</head>", `${head}</head>`), ...pages });
  const app = await startFrom();
  const text = await app.shown(app.source);
  return { text, copy: await fileOf(app, app.source) };
}

const mathJax = '<script src="https://cdn.example/mathjax/tex-mml-chtml.js"></script>';

const answer =
  (type: string, body: string | Buffer = "", status = 200) =>
  (_: unknown, response: ServerResponse) =>
    void response.writeHead(status, { "Content-Type": type }).end(body);

describe("adding a page", () => {
  test("starts a Project named after it, with its article alone", async () => {
    await open({ "/on": redirectTo("/page"), "/page": articlePage("<h2>An example</h2><p>The even numbers.</p>", "Groups &amp; <i>rings</i>") });
    vi.setSystemTime(new Date("2026-05-04T12:00:00Z"));
    const app = await startFrom("http://maths.example/on#part");
    expect(await app.learner.query(api.projects.list, {})).toMatchObject([{ name: "Groups & <i>rings</i>" }]);
    expect(app.read).toMatchObject({ kind: "web", page: { address: "http://maths.example/page" } });
    expect(new Date(app.read.page!.savedAt).toISOString()).toMatch(/^2026-05-04/);

    const text = await app.shown(app.source);
    const copy = await fileOf(app, app.source);
    expect(text).toContain("## An example\n\nThe even numbers.");
    expect(copy).toContain("Saved on 2026-05-04 from ");
    for (const saved of [text, copy]) expect(saved).not.toMatch(/Home|Shop|calculator|cookies/);
  });

  test("stands beside another Source, and can take the place of one that couldn't be read", async () => {
    await open({ "/page": ARTICLE });
    const app = textApp();
    const { project, source } = await app.start("", "Empty.md");
    expect(await app.read(project)).toMatchObject({ status: "failed" });
    app.answerWith(chaptersAt());
    const replacement = await app.learner.action(api.webPages.save, { address: "http://maths.example/page" });
    await app.learner.mutation(api.sources.tryAgain, { source, replacement });
    expect(await app.read(project)).toMatchObject({ _id: source, name: "Quotient groups", kind: "web", status: "ready" });

    const other = await app.learner.action(api.webPages.save, { address: "http://maths.example/page?2" }).catch(() => undefined);
    expect(other).toBeUndefined();
    const second = await app.learner.action(api.webPages.save, { address: "http://maths.example/page" });
    await app.learner.mutation(api.sources.add, { project, ...second });
    await app.read(project);
    expect(await app.learner.query(api.sources.list, { project })).toMatchObject([{ kind: "web" }, { kind: "web" }]);
  });

  test("its headings make the list of contents", async () => {
    await open({ "/page": articlePage("<h2>Cosets</h2><p>One.</p><h3>Left</h3><p>Two.</p><h2>Kernels</h2><p>Three.</p>") });
    const { learner, source } = await startFrom();
    const [chapter] = await learner.query(api.textBook.contents, { source });
    const titles = [chapter!.title, ...chapter!.headings.map(({ title }) => title)];
    expect(titles.slice(-3)).toEqual(["Cosets", "Left", "Kernels"]);
  });

  const form = '<form><input name="user"><input type="password"><button>Sign in</button></form>';
  test.each([
    ["that needs a login", answer("text/html", "Who are you?", 401), /needs a login.*PDF/],
    ["that keeps apps out", answer("text/html", "No.", 403), /needs a login.*PDF/],
    ["with a login in place of the article", answer("text/html", articlePage("").replace("<main>", `<main>${form}`)), /needs a login.*PDF/],
    ["with no article", answer("text/html", "<title>Shop</title><p>Turn on JavaScript.</p>"), /no article.*PDF/],
    ["that is empty", answer("text/html"), /no article.*PDF/],
    ["that is a picture", answer("image/png", "PNG"), /doesn't lead to a web page.*PDF/],
    ["that is a PDF", answer("application/pdf", "%PDF-1.7"), /leads to a PDF/],
    ["that isn't there", answer("text/html", articlePage(""), 404), /no page at this address/],
    ["whose site is broken", answer("text/html", articlePage(""), 500), /error \(500\)/],
  ])("one %s is refused with the reason", async (_name, page, reason) => {
    await open({ "/page": page });
    expect(await refusalOf("http://maths.example/page")).toMatch(reason);
  });

  test.each([
    ["with more elements than any article has", "<p><b>One</b></p>".repeat(60_000)],
    ["with more text than two textbooks", `<p>${"word ".repeat(200)}</p>`.repeat(2600)],
  ])("one %s is refused before it takes too much of the computer", async (_name, article) => {
    await open({ "/page": articlePage(article) });
    expect(await refusalOf("http://maths.example/page")).toMatch(/too long.*PDF/);
  });

  test("only the Learner can add one, and only from an address on the web", async () => {
    await open({ "/page": ARTICLE });
    const app = textApp();
    await expect(app.t.action(api.webPages.save, { address: "http://maths.example/page" })).rejects.toThrow(/sign/i);
    expect(site.requests).toEqual([]);
    const sent = await app.learner.action(api.webPages.save, { address: "http://maths.example/page" });
    // The page shows this address as a link.
    const forged = { ...sent, page: { address: "javascript:alert(1)", savedAt: 0 } };
    await expect(app.learner.mutation(api.projects.create, forged)).rejects.toThrow(/address/);
  });

  test("letters in an older encoding are read as they were meant", async () => {
    const page = Buffer.from(ARTICLE.replace('<meta charset="utf-8">', "").replace("An example", "Erd\u0151s"), "latin1");
    page[page.indexOf("Erd") + 3] = 0xf5;
    await open({ "/page": answer("text/html; charset=iso-8859-2", page) });
    const app = await startFrom();
    expect(await app.shown(app.source)).toContain("## Erdős");
  });
});

describe("the saved copy", () => {
  test("has the article's pictures in it, and descriptions of those that can't be had", async () => {
    const png = Buffer.from("iVBORw0KGgo=", "base64");
    const { text, copy } = await savedOf(
      `<p>One <img src="/square.png" alt="A square"></p><p>Two <img src="/gone.png" alt="A gone one"></p>
       <p>Three <img src="http://192.168.1.1/router.png" alt="A router"></p><p>Four <img src="/moved.png" alt="A moved one"></p>
       <p>Five <img src="/page" alt="A page"></p>`,
      { "/square.png": answer("image/png", png), "/moved.png": redirectTo("http://127.0.0.1/secret.png") },
    );
    const [image, ...others] = copy.match(/<img[^>]*>/g)!;
    expect(others).toEqual([]);
    expect(image).toContain('src="data:image/png;base64,iVBORw0KGgo="');
    expect(image).toContain('alt="A square"');
    for (const name of ["gone one", "router", "moved one", "page"]) expect(copy).toContain(`[Picture: A ${name}]`);
    expect(text).toContain("One [Picture: A square]");
    expect(site.connectedTo.every((address) => address === PUBLIC)).toBe(true);
    for (const { headers } of site.requests) expect(headers).not.toHaveProperty("referer");
  });

  test("says that a drawing was there, and has a picture that is given only in several sizes", async () => {
    const { text, copy } = await savedOf(
      `<figure><svg role="img" aria-label="A triangle" width="200" height="100"><path d="M0 0L9 9L0 9z"></path></svg><figcaption>Figure 1</figcaption></figure>
       <p>Then <img srcset="/small.png 1x, /large.png 2x" alt="A square"></p>`,
      { "/large.png": answer("image/png", Buffer.from("iVBORw0KGgo=", "base64")), "/small.png": answer("image/png", "small") },
    );
    expect(text).toContain("[Picture: A triangle]\n\nFigure 1");
    expect(copy).toMatch(/Then <img[^>]*base64,iVBORw0KGgo=/);
  });

  test("keeps the numbers of a list in which one entry is very long", async () => {
    const long = Array.from({ length: 12 }, (_, i) => `<p>part${i} ${"word ".repeat(120)}</p>`).join("");
    const { text } = await savedOf(`<ol><li>${long}</li><li>Second one.</li><li>Third one.</li></ol>`);
    expect(text).toContain("2. Second one.\n3. Third one.");
    expect(text.match(/part\d+/g)).toEqual(Array.from({ length: 12 }, (_, i) => `part${i}`));
  });

  test("shows the tags that a page writes about as text", async () => {
    const { text } = await savedOf("<p>Take a vector&lt;int&gt; or &amp;lt; here.</p>");
    expect(text).toContain(String.raw`Take a vector\<int> or \&lt; here.`);
  });

  test("has nothing in it that could run or load anything", async () => {
    const { copy } = await savedOf(
      `<p onclick="steal()">One <a href="javascript:steal()">two</a> <a href="/three">three</a>.</p>
       <script>steal()</script><style>@import "http://evil.example/a.css"</style><p style="background: url(http://evil.example/b.png)">Four.</p>
       <form action="http://evil.example/"><input value="five"><button>Send</button></form>
       <iframe src="http://evil.example/c"></iframe><svg><script>steal()</script></svg>
       <math><mtext><style>steal</style></mtext><mi href="javascript:steal()">x</mi></math>`,
    );
    expect(copy).not.toMatch(/steal|evil|<script|<form|<input|<iframe|<svg|style=/);
    expect(copy).toContain('<a href="http://maths.example/three">three</a>');
  });

  test.each([
    ["MathML with its LaTeX", '<math alttext="g^{-1}"><msup><mi>g</mi><mrow><mo>−</mo><mn>1</mn></mrow></msup></math>', "$g^{-1}$"],
    ["MathML alone", "<math><mfrac><mi>a</mi><mi>b</mi></mfrac></math>", String.raw`$\frac{a}{b}$`],
    ["LaTeX in brackets", String.raw`\(g^{-1}\)`, "$g^{-1}$"],
    ["LaTeX in dollar signs", "$g^{-1}$ for $5 or $6", String.raw`$g^{-1}$ for \$5 or \$6`],
    ["LaTeX with words in it", String.raw`\(a\mbox{ if }b\)`, String.raw`$a\text{ if }b$`],
    // It can't be typeset. The model can read it all the same.
    ["LaTeX with a command that nobody knows", String.raw`\(\ourOwn{x}\)`, String.raw`$\ourOwn{x}$`],
  ])("%s is LaTeX for the model, and typeset for the Learner", async (_name, written, latex) => {
    const { text, copy } = await savedOf(`<p>Take ${written} here.</p>`, {}, mathJax);
    expect(text).toContain(`Take ${latex} here.`);
    expect(copy).toMatch(/Take <math data-latex="[^"]+"><.*<\/math>/);
  });

  test("has no letters of a formula where browsers draw none", async () => {
    const { copy } = await savedOf(String.raw`<p>Take \(\mathop {\lim }\limits_{h \to 0} h\) here.</p>`, {}, mathJax);
    expect(copy).toContain("<mi>lim</mi>");
    // Such an element is drawn only if it has nothing but text in it.
    expect(copy).not.toMatch(/<m(?:[ions]|text)\b[^>]*>[^<]*<m/);
  });

  test("numbers its equations as the page does", async () => {
    const equation = String.raw`\begin{equation}\label{one} a = b \end{equation}`;
    const { text } = await savedOf(String.raw`<p>By \eqref{one} it holds.</p><p>${equation}</p>`, {}, mathJax);
    expect(text).toContain("By (1) it holds.");
    expect(text).toContain(String.raw`a = b \tag{1}`);
  });

  test("a long table is cut between its rows, each part with the names of the columns", async () => {
    const rows = Array.from({ length: 400 }, (_, i) => `<tr><td>row${i}</td><td>${"word ".repeat(5)}</td></tr>`).join("");
    const { copy } = await savedOf(`<table><thead><tr><th>Name</th><th>Words</th></tr></thead><tbody>${rows}</tbody></table>`);
    const tables = copy.match(/<table>.*?<\/table>/gs)!;
    expect(tables.length).toBeGreaterThan(2);
    for (const table of tables) expect(table).toMatch(/^<table><thead><tr><th>Name/);
    expect(copy.match(/row\d+/g)).toEqual(Array.from({ length: 400 }, (_, i) => `row${i}`));
  });
});

test("a Citation to a page names the nearest heading, and opens the saved copy there", async () => {
  await open({
    "/page": articlePage('<h2>Ideals of Z</h2><p>An ideal <b>absorbs</b> products from <math alttext="R"><mi>R</mi></math>, on both sides.</p>'),
  });
  const app = await startFrom();
  await app.chapters(app.source);
  app.answerWith([looksUp({ search: ["ideal absorbs"] })], (request) => {
    const [, n] = /<passage page="(\d+)"/.exec(request.messages.at(-1)!.text)!;
    return [judged("asks_fact"), `It does [p. ${n} "absorbs products from R, on both sides"].`];
  });
  const thread = await app.learner.mutation(api.threads.start, { project: app.project, text: "What is an ideal?" });
  const { shown, citations } = await app.replyIn(thread);
  expect(shown.replaceAll("\u2063", "")).toBe("It does (Ideals of Z).");
  const { source, page: n, words, found } = citations![0]!;
  expect(found).toBe(true);
  expect(await app.learner.query(api.pages.text, { source, n, words })).toMatchObject({ book: "Quotient groups", heading: "Ideals of Z" });
  // The panel opens the copy at the paragraph by the same number.
  const copy = await fileOf(app, source);
  expect(copy.split(`data-piece="${n}"`)[1]).toContain("absorbs");
});
