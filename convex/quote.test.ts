// @vitest-environment node
// LiteParse is a Node program, and Convex runs it in Node too.
import { convexTest } from "convex-test";
import { expect, test, vi } from "vitest";
import { fakeFetch } from "../tests/fakeModel";
import { makePdf } from "../tests/pdf";
import { api } from "./_generated/api";
import schema from "./schema";

// Finding the Chapters of what was read: there are none.
vi.stubGlobal("fetch", fakeFetch(() => ['{"entries": []}']));

/** A Source of one page, with LiteParse's text and the vision model's as given. */
async function pageWith({ parsed, read }: { parsed: string; read?: string }) {
  const t = convexTest(schema);
  const learner = t.withIdentity({ subject: "learner" });
  const pdf = makePdf([[{ text: "A group is a set.", x: 72, y: 100 }]], { labels: { 0: "<</S/D/St 7>>" } });
  const file = await t.run((ctx) => ctx.storage.store(new Blob([pdf])));
  const { project, source } = await learner.mutation(api.projects.create, { file, fileName: "Algebra.pdf" });
  await vi.waitFor(async () => {
    expect(await learner.query(api.sources.list, { project })).toMatchObject([{ status: "ready" }]);
  }, 4000);
  await t.run(async (ctx) => {
    const [page] = await ctx.db.query("pages").collect();
    const vision = read === undefined ? undefined : { text: read, model: "fake-1" };
    await ctx.db.patch(page!._id, { text: parsed, vision, status: vision ? "read" : "waiting" });
  });
  const open = (words?: string, n = 1) => learner.query(api.pages.text, { source, n, words });
  return { t, source, open, cited: async (words: string) => (await open(words))?.cited };
}

const filler = (name: string, count = 6) =>
  Array.from({ length: count }, (_, i) => `Sentence ${name}${i} says something about groups.`).join(" ");

test("a page's text is the vision model's, or LiteParse's until there is one", async () => {
  const [parsed, read] = ["The set x2 is a group.", "The set $x^2$ is a group."];
  const page = { book: "Algebra", printed: "7", cited: null };
  expect(await (await pageWith({ parsed })).open()).toEqual({ ...page, text: parsed, state: "unread" });
  expect(await (await pageWith({ parsed, read })).open()).toEqual({ ...page, text: read, state: "read" });
});

test("there is no text for a page that hasn't been reached or doesn't exist", async () => {
  expect(await (await pageWith({ parsed: "One." })).open(undefined, 2)).toBeNull();
});

test("another owner can't read a page's text", async () => {
  const { t, source } = await pageWith({ parsed: "One." });
  const other = t.withIdentity({ subject: "other" });
  await expect(other.query(api.pages.text, { source, n: 1 })).rejects.toMatchObject({ data: { code: "NO_SOURCE" } });
});

test("the cited words are quoted with whole sentences around them, and not the whole page", async () => {
  const sentence = "The left cosets of $H$ in $G$ all have the same size.";
  const read = `${filler("first")}\n\n${filler("second")} ${sentence} ${filler("third")}\n\n${filler("last")}`;
  const { cited } = await pageWith({ parsed: "", read });
  const found = await cited("cosets of H in G all have");
  expect(found?.words).toBe("cosets of $H$ in $G$ all have");
  expect(found?.quote).toContain(sentence);
  expect(found?.quote).toMatch(/^Sentence second\d .*Sentence third\d says something about groups\.$/s);
  expect(found!.quote.length).toBeLessThan(600);
});

test("a short page is quoted whole", async () => {
  const read = "# Cosets\n\nAll cosets have the same size.";
  expect((await (await pageWith({ parsed: "", read })).cited("have the same size"))?.quote).toBe(read);
});

test("what is typeset as one is never cut", async () => {
  const formula = "$$\n|G| = [G : H]\n\n\\cdot |H|.\n$$";
  const theorem = `**Theorem 6.10.** *Let G be finite. ${filler("long", 8)} Then the order of H divides it.*`;
  const table = `| Name | Order |\n|---|---|\n${Array.from({ length: 12 }, (_, i) => `| Group number ${i} | is of order ${i} |`).join("\n")}`;
  const read = [filler("first"), formula, filler("second"), theorem, filler("third"), table, filler("last")].join("\n\n");
  const { cited } = await pageWith({ parsed: "", read });
  expect((await cited("Sentence second0 says something"))?.quote).toContain(formula);
  expect((await cited("the order of H divides it"))?.quote).toContain(theorem);
  expect((await cited("number 11 is of order 11"))?.quote).toContain(table);
});

test("text that has no sentences is cut between words, and not inside a formula", async () => {
  const words = (name: string) => Array.from({ length: 400 }, (_, i) => `${name}${i} $x + ${i}$`).join(" ");
  const { cited } = await pageWith({ parsed: "", read: `${words("left")} the cosets of a subgroup ${words("right")}` });
  const { quote } = (await cited("the cosets of a subgroup"))!;
  expect(quote).toMatch(/^… left3\d\d \$x \+ 3\d\d\$ .* the cosets of a subgroup right0 .* \$x \+ \d+\$ …$|^… \$x \+ 3\d\d\$ left.* …$/);
  expect(quote.split("$").length % 2).toBe(1);
  expect(quote.length).toBeLessThan(500);
});

test("if the vision model corrected the words, their sentence is marked", async () => {
  const parsed = `${filler("first")} Let G be a finite gronp and let H be one of its subgronps. ${filler("last")}`;
  const read = `${filler("first")} Let $G$ be a finite group and let $H$ be one of its subgroups. ${filler("last")}`;
  const found = await (await pageWith({ parsed, read })).cited("let H be one of its subgronps");
  expect(found?.words).toBe("Let $G$ be a finite group and let $H$ be one of its subgroups.");
  expect(found?.quote).toContain(found!.words);
});

test("words that aren't on the page are not quoted", async () => {
  const { cited } = await pageWith({ parsed: filler("first"), read: filler("first") });
  expect(await cited("words that nobody printed here")).toBeNull();
  expect(await cited("")).toBeNull();
});
