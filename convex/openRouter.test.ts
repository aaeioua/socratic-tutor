// @vitest-environment node
// LiteParse is a Node program, and Convex runs it in Node too.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { definition, finds, ideal, learnerApp as learnerWithBook, outline, twoParts } from "../tests/chapterBook";
import { judged } from "../tests/fakeModel";
import { GOOD_KEY, KEY_WITHOUT_CAP } from "../tests/fakeOpenRouter";
import type { Answer, Cap, OpenRouterRequest } from "../tests/fakeOpenRouter";
import { learnerInThread, OPENING, seconds } from "../tests/learnerInThread";
import { standIns } from "../tests/onOpenRouter";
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
  vi.unstubAllEnvs();
});

const SONNET = "anthropic/claude-sonnet-5.6";
const HAIKU = "anthropic/claude-haiku-5.5";
const DATED_SONNET = "anthropic/claude-sonnet-5.6-20261221";
const SIGNED_OUT = { problem: { message: "The app isn't signed in to Claude. Run:", command: "claude-login" } };

/** A Learner in a Thread, with stand-ins for OpenRouter and for Claude Code. Without `key`, none has been entered. */
async function onOpenRouter({ key = GOOD_KEY, claude }: { key?: string | null; claude?: Parameters<typeof standIns>[1] } = {}) {
  const app = await learnerInThread();
  const answers: Answer[] = [];
  const outside = standIns(() => answers.shift() ?? [judged("other"), "Go on."], claude);
  const all = {
    ...app,
    ...outside,
    answers,
    save: (key: string) => app.learner.action(api.openRouterKey.save, { key }),
    remove: () => app.learner.action(api.openRouterKey.remove, {}),
    key: () => app.learner.query(api.openRouterKey.get),
    pick: (provider: "claude" | "openrouter", project?: typeof app.project) => app.learner.action(api.modelSettings.chooseProvider, { provider, project }),
    choose: (job: "tutoring" | "concept_map" | "reading", model: string) =>
      app.learner.action(api.modelSettings.chooseModel, { job, provider: "openrouter", model }),
    settings: () => app.learner.query(api.modelSettings.get),
    notice: () => app.learner.query(api.access.tutoring, {}),
    async hears(text: string, ...replies: Answer[]) {
      answers.push(...replies);
      await app.send(text);
      await app.replyEnds();
      return (await app.read()).at(-1)!;
    },
  };
  if (key) {
    await all.save(key);
    await all.pick("openrouter");
  }
  return all;
}

const refusedWith = (code: string, message: string) => ({ data: { code, message: expect.stringContaining(message) as string } });
const partsOf = (request: OpenRouterRequest) => request.messages.flatMap(({ content }) => (typeof content === "string" ? [{ type: "text", text: content }] : content));
const imagesIn = (request: OpenRouterRequest) => partsOf(request).flatMap(({ image_url }) => (image_url ? [image_url.url] : []));

describe("the key", () => {
  test("is checked when it is pasted, and only its last four characters are shown", async () => {
    const app = await onOpenRouter({ key: null });
    expect(await app.key()).toEqual({ isMissing: false });
    await app.save(` ${GOOD_KEY}\n`);
    expect(await app.key()).toEqual({ lastFour: "7f3a", hasCap: true, cap: { limit: 10, left: 6.6, period: "monthly", resetsAt: Date.UTC(2100, 0) }, isMissing: false });
  });

  test("is refused with the reason if it is wrong, and the earlier one stays", async () => {
    const app = await onOpenRouter();
    await expect(app.save("sk-or-v1-somebody-elses-key-1234")).rejects.toMatchObject(refusedWith("KEY_REFUSED", "OpenRouter doesn't know this key"));
    await expect(app.save("sk-or-v1-planted-key-that-manages-keys-11aa")).rejects.toMatchObject(refusedWith("KEY_REFUSED", "only manages other keys"));
    await expect(app.save('two words"')).rejects.toMatchObject(refusedWith("KEY_REFUSED", "isn't an OpenRouter key"));
    app.state.isDown = true;
    await expect(app.save(KEY_WITHOUT_CAP)).rejects.toMatchObject(refusedWith("NOT_REACHED", "couldn't reach OpenRouter"));
    app.state.isDown = false;
    expect((await app.key()).lastFour).toBe("7f3a");
    expect(await app.hears("Hi", ["Hello."])).toMatchObject({ shown: "Hello." });
  });

  test("can be replaced, also by one without a cap, and removed", async () => {
    const app = await onOpenRouter();
    await app.save(KEY_WITHOUT_CAP);
    expect(await app.key()).toEqual({ lastFour: "9b2c", hasCap: false, isMissing: false });
    expect(await app.hears("Hi", ["Hello."])).toMatchObject({ shown: "Hello." });
    await app.remove();
    expect(await app.key()).toEqual({ isMissing: false });
    expect((await app.notice()).problem?.message).toContain("no OpenRouter key");
  });

  test("is in no table and no log line", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const app = await onOpenRouter();
    await app.hears("Hi", { status: 401, error: { message: `No user for ${GOOD_KEY}` } });
    await app.hears("Again", { status: 500, error: { message: `Broken by ${GOOD_KEY}` } });
    await app.hears("And again", { status: 418, error: { message: `Odd: ${GOOD_KEY}` } });
    const tables = await app.t.run(async (ctx) => [
      await ctx.db.query("settings").collect(),
      await ctx.db.query("messages").collect(),
      await ctx.db.system.query("_scheduled_functions").collect(),
    ]);
    expect(JSON.stringify(tables)).toContain("And again");
    expect(JSON.stringify(tables)).not.toContain("7f3a");
    expect(log.mock.calls.map(String).join()).not.toContain("7f3a");
  });

  test("has to be entered again after a Backup was loaded into another install", async () => {
    const app = await onOpenRouter();
    // The tables are there, but not what Convex's environment held.
    vi.stubEnv("OPENROUTER_API_KEY", undefined);
    expect(await app.key()).toMatchObject({ isMissing: true });
    expect((await app.notice()).problem?.message).toContain("has to be entered again");
    await app.save(GOOD_KEY);
    expect(await app.key()).toMatchObject({ lastFour: "7f3a", isMissing: false });
    expect((await app.notice()).problem).toBeUndefined();
  });
});

describe("choosing models", () => {
  test("picking OpenRouter fills in all three jobs with the Claude models of Claude Pro, and back", async () => {
    const app = await onOpenRouter({ key: null });
    await expect(app.pick("openrouter")).rejects.toMatchObject(refusedWith("NO_KEY", "no OpenRouter key"));
    await app.save(GOOD_KEY);
    expect((await app.settings()).tutoring).toMatchObject({ model: "claude-sonnet-5-6" });
    await app.pick("openrouter");
    expect(await app.settings()).toMatchObject({
      tutoring: { provider: "openrouter", model: SONNET, effort: "low" },
      concept_map: { provider: "openrouter", model: SONNET, effort: "low" },
      reading: { provider: "openrouter", model: HAIKU, effort: "high" },
    });
    await app.pick("claude");
    const { tutoring, reading } = await app.settings();
    expect([tutoring.model, tutoring.provider, reading.model]).toEqual(["claude-sonnet-5-6", undefined, "claude-haiku-5-5"]);
  });

  test("a key changes no model by itself, also if Claude can't answer, and a Learner without Claude can pick OpenRouter", async () => {
    for (const claude of [{ access: SIGNED_OUT }, { offered: [] }]) {
      const app = await onOpenRouter({ key: null, claude });
      await app.save(GOOD_KEY);
      expect((await app.settings()).tutoring).toMatchObject({ model: "claude-sonnet-5-6" });
      await app.pick("openrouter");
      expect(await app.hears("Hi", ["Hello."])).toMatchObject({ shown: "Hello.", model: DATED_SONNET });
      vi.unstubAllEnvs();
    }
  });

  test("any other paid model can be chosen, with the levels that the list reports", async () => {
    const app = await onOpenRouter();
    const offered = await app.learner.action(api.modelSettings.offeredOnOpenRouter);
    expect(offered.map(({ model }) => model)).toEqual(["anthropic/claude-opus-5.6", SONNET, HAIKU, "z-ai/glm-5.3", "plain/seer"]);
    expect(offered[3]).toEqual({ provider: "openrouter", model: "z-ai/glm-5.3", name: "Z.ai: GLM 5.3", levels: ["none", "minimal", "high"], readsImages: false });

    await app.choose("tutoring", "z-ai/glm-5.3");
    expect((await app.settings()).tutoring).toMatchObject({ model: "z-ai/glm-5.3", levels: ["none", "minimal", "high"] });
    await app.hears("Hi", ["Hello."]);
    expect(app.requests.at(-1)).toMatchObject({ model: "z-ai/glm-5.3" });
    expect(app.requests.at(-1)!.reasoning).toBeUndefined();
    await app.learner.mutation(api.modelSettings.chooseEffort, { job: "tutoring", effort: "minimal" });
    await app.hears("Hi", ["Hello."]);
    expect(app.requests.at(-1)!.reasoning).toEqual({ effort: "minimal" });

    await app.choose("tutoring", "plain/seer");
    expect((await app.settings()).tutoring.levels).toEqual([]);
    await expect(app.choose("reading", "z-ai/glm-5.3")).rejects.toMatchObject({ data: { code: "NO_IMAGES" } });
    await expect(app.choose("tutoring", "z-ai/glm-5.3:free")).rejects.toMatchObject({ data: { code: "NOT_OFFERED" } });
  });

  test("one job can be on Claude and another on OpenRouter", async () => {
    const asked: string[] = [];
    const app = await onOpenRouter({ claude: { answer: ({ job, model }) => (asked.push(`${job} ${model}`), ['<photo n="1">\n$x = 2$\n</photo>']) } });
    await app.pick("claude");
    await app.choose("tutoring", "z-ai/glm-5.3");
    await app.hears("Hi", [judged("other"), "Hello."]);
    expect(app.requests.map(({ model }) => model)).toEqual(["z-ai/glm-5.3"]);
    // That one can't read images, so the one for pages reads the photos.
    await app.learner.action(api.photos.read, { project: app.project, photos: [new Uint8Array([0xff, 0xd8, 0xff]).buffer] });
    expect(asked).toEqual(["photos claude-haiku-5-5"]);
    expect(app.requests).toHaveLength(1);
  });

  test("a Project can have OpenRouter for itself", async () => {
    const app = await onOpenRouter();
    await app.pick("claude");
    await app.pick("openrouter", app.project);
    expect((await app.settings()).tutoring.provider).toBeUndefined();
    expect((await app.learner.query(api.modelSettings.getForProject, { project: app.project })).project.reading).toMatchObject({ provider: "openrouter", model: HAIKU });
    expect(await app.hears("Hi", ["Hello."])).toMatchObject({ shown: "Hello." });
    await expect(app.t.withIdentity({ subject: "stranger" }).action(api.modelSettings.chooseProvider, { provider: "claude", project: app.project })).rejects.toMatchObject({ data: { code: "NO_PROJECT" } });
  });
});

describe("a reply", () => {
  test("streams, counts, and keeps the dated name of the model and its effort", async () => {
    const app = await onOpenRouter();
    await app.hears("Hi", OPENING);
    app.answers.push([judged("right"), "Yes. ", 3000, "Go on."]);
    await app.send("It is.");
    await seconds(2);
    expect((await app.read()).at(-1)).toMatchObject({ shown: "Yes. ", status: "writing" });
    await app.replyEnds();
    const reply = (await app.read()).at(-1)!;
    expect(reply).toMatchObject({ shown: "Yes. Go on.", status: "complete", model: DATED_SONNET });
    await app.learner.mutation(api.flags.flag, { reply: reply._id, reason: "not_helpful" });
    expect(await app.learner.query(api.flags.exported, { reply: reply._id })).toMatchObject({ model: DATED_SONNET, effort: "low" });
    expect((await app.log()).map(({ model }) => model)).toEqual([DATED_SONNET]);
  });

  test("is asked for with a ban on training, each turn a message of its own after the same start", async () => {
    const app = await onOpenRouter();
    await app.hears("Hi", OPENING);
    await app.hears("Is it?", [judged("other", { pages: "look_up" }), '<find>{"search": ["kernel"]}</find>'], [judged("other"), "It is."]);
    await app.hears("Thanks", ["Well done."], [judged("other")]);
    expect(app.requests).toHaveLength(5);
    for (const { provider } of app.requests) expect(provider).toEqual({ data_collection: "deny" });
    expect(app.requests[1]!.messages.map(({ role }) => role)).toEqual(["system", "user", "assistant", "user"]);

    const unmarked = (request: OpenRouterRequest) => request.messages.map(({ role, content }) => [role, typeof content === "string" ? content : content.map(({ cache_control: _, ...part }) => part)]);
    const textOf = (request: OpenRouterRequest) => unmarked(request).map(([role, content]) => [role, typeof content === "string" ? [{ type: "text", text: content }] : content]);
    const replies = app.requests.slice(0, 4);
    for (const [i, request] of replies.slice(1).entries()) {
      const before = textOf(replies[i]!);
      expect(textOf(request).slice(0, before.length)).toEqual(before);
    }
    // Claude reuses only what ends at a mark, and takes four at most. The last one of a request has to be there in the next.
    const marked = (request: OpenRouterRequest) => request.messages.flatMap(({ content }, i) => (typeof content !== "string" && content.at(-1)!.cache_control ? [i] : []));
    expect(replies.map(marked)).toEqual([[0, 1], [0, 1, 3], [0, 3, 5], [0, 5, 7]]);
  });

  test("gets the Learner's photos", async () => {
    const app = await onOpenRouter();
    await app.learner.action(api.photos.read, { project: app.project, photos: [new Uint8Array([0xff, 0xd8, 0xff]).buffer] });
    expect(app.requests.at(-1)).toMatchObject({ model: SONNET, reasoning: { effort: "high" }, provider: { data_collection: "deny" } });
    expect(imagesIn(app.requests.at(-1)!)).toEqual(["data:image/jpeg;base64,/9j/"]);
    app.answers.push([judged("other"), "I see."]);
    await app.saysWithPhoto("$x = 2$");
    expect(imagesIn(app.requests.at(-1)!)).toEqual([`data:image/jpeg;base64,${btoa("work")}`]);
    expect((await app.read()).at(-1)!.shown).toBe("I see.");
  });

  test("that is stopped ends the request, and keeps its text and model", async () => {
    const app = await onOpenRouter();
    app.answers.push([judged("other"), "So ", 20_000, "it is."]);
    await app.send("Go on");
    await seconds(2);
    await app.stop();
    await seconds(1);
    expect(app.signals.at(-1)!.aborted).toBe(true);
    expect((await app.read()).at(-1)).toMatchObject({ shown: "So ", status: "stopped", model: DATED_SONNET });
  });

  test("whose stream breaks off is written again", async () => {
    const app = await onOpenRouter();
    app.answers.push(["Hel", { breakOff: true }], ["Hello."], [judged("other")]);
    await app.send("Hi");
    await app.replyEnds();
    expect((await app.read()).at(-1)).toMatchObject({ shown: "Hello.", status: "complete" });
  });

  test.each<[string, Answer, string]>([
    ["a key that OpenRouter no longer takes", { status: 401, error: { message: "User not found." } }, "OpenRouter doesn't accept the app's key any more"],
    ["no credit", { status: 402, error: { message: "Insufficient credits." } }, "no credit left"],
    ["no service that forbids training", { status: 404, error: { message: "No endpoints found matching your data policy" } }, "train on"],
    ["a model that is gone", { status: 404, error: { message: "No endpoints found for a/b." } }, "doesn't have this model any more"],
    ["a service that was too slow", { status: 504, error: { message: "Timed out" } }, "busy or unavailable"],
    ["a busy model that asks for a longer wait", { status: 429, error: { message: "Provider returned error" }, retryAfter: 60 }, "busy or unavailable"],
    ["a request that can't be used", { status: 400, error: { message: "Prompt is too long" } }, "Prompt is too long"],
    ["something unknown", { status: 418, error: { message: "I'm a teapot" } }, "I'm a teapot"],
    ["a filter", [{ finish: "content_filter" }], "declined"],
    ["a filter on what was asked", { status: 403, error: { message: "Input flagged", metadata: { reasons: ["violence"], flagged_input: "…", provider_name: "P" } } }, "A content filter"],
    ["a filter on the answer", [{ error: { code: 403, message: "Blocked", metadata: { error_type: "content_policy_violation" } } }], "A content filter"],
    ["a refusal of an unknown kind", { status: 403, error: { message: "This model is not available in your region." } }, "not available in your region"],
    ["a withdrawn model with a paid version", { status: 404, error: { message: "No endpoints found for a/b:free. Use a/b instead." } }, "Choose another one"],
    ["a cap that resets", { status: 403, error: { message: "Limit", metadata: { limit_source: "openrouter_key_limit", limit_usd: 10, spend_usd: 10.2, resets_at: "2100-01-01T00:00:00.000Z" } } }, "limit of $10 on OpenRouter is used up"],
    ["a cap that never resets", { status: 403, error: { message: "Limit", metadata: { limit_usd: 2.5, spend_usd: 2.5, resets_at: null } } }, "limit of $2.50 on OpenRouter is used up. It never resets"],
    ["a cap without amounts", { status: 402, error: { message: "Limit", metadata: { limit_source: "openrouter_key_limit" } } }, "limit on OpenRouter is used up"],
  ])("that doesn't come leaves the message waiting, with the reason: %s", async (_name, answer, reason) => {
    const app = await onOpenRouter();
    expect(await app.hears("Hi", answer)).toMatchObject({ role: "learner", shown: "Hi", status: "waiting", problem: { message: expect.stringContaining(reason) as string } });
    expect(app.requests).toHaveLength(1);
  });

  const CAP_USED_UP = { limit_source: "openrouter_key_limit", limit_usd: 10, spend_usd: 10.2, resets_at: "2100-01-01T00:00:00.000Z" };

  test("that a cap prevents says when that resets, and the message can be sent again", async () => {
    const app = await onOpenRouter();
    const message = await app.hears("Hi", { status: 403, error: { message: "Limit", metadata: CAP_USED_UP } });
    expect(message.problem).toMatchObject({ until: Date.UTC(2100, 0), ofKey: true });
    app.answers.push(["Hello."], [judged("other")]);
    await app.learner.mutation(api.messages.sendAgain, { message: message._id, text: "Hi" });
    await app.replyEnds();
    expect((await app.read()).at(-1)).toMatchObject({ shown: "Hello.", status: "complete" });
  });

  const BUSY: [string, Answer, string][] = [
    ["a full pool", { status: 429, error: { message: "Provider returned error", metadata: { limit_source: "upstream_provider_shared_pool" } } }, "busy"],
    ["no service", { status: 503, error: { message: "No provider" } }, "busy"],
    ["a page of HTML", { status: 502, error: { message: "" } }, "busy"],
    ["an error before the first word", [{ error: { code: 502, message: "Provider disconnected" } }], "busy"],
    ["costs that aren't settled", { status: 402, error: { message: "In flight", metadata: { limit_source: "openrouter_in_flight_budget" } }, retryAfter: 5 }, "earlier requests"],
  ];

  test.each(BUSY)("that is held up is tried twice more within about 10 seconds, and the Thread says so: %s", async (_name, answer, reason) => {
    const app = await onOpenRouter();
    app.answers.push(answer, answer, answer);
    await app.send("Hi");
    await seconds(2);
    expect((await app.read()).at(-1)).toMatchObject({ status: "writing", waitsFor: { message: expect.stringContaining(reason) as string } });
    await seconds(10);
    expect((await app.read()).at(-1)).toMatchObject({ shown: "Hi", status: "waiting", problem: { message: expect.stringContaining(reason) as string } });
    expect(app.requests).toHaveLength(3);
    await seconds(60);
    expect(app.requests).toHaveLength(3);
  });

  test.each(BUSY)("comes if another try works: %s", async (_name, answer) => {
    const app = await onOpenRouter();
    const reply = await app.hears("Hi", answer, [judged("other"), "Hello."]);
    expect(reply).toMatchObject({ shown: "Hello.", status: "complete" });
    expect(reply.waitsFor).toBeUndefined();
    expect(app.requests.map(({ model }) => model)).toEqual([SONNET, SONNET]);
  });

  test("isn't asked for again once it is stopped", async () => {
    const app = await onOpenRouter();
    app.answers.push({ status: 503, error: { message: "No provider" } });
    await app.send("Hi");
    await seconds(1);
    await app.stop();
    await seconds(20);
    expect(app.requests).toHaveLength(1);
    expect((await app.read()).at(-1)).toMatchObject({ shown: "Hi", status: "waiting" });
  });

  test("that is cut short by an error or its length keeps what there is", async () => {
    const app = await onOpenRouter();
    expect(await app.hears("Hi", ["Well, ", { error: { code: 502, message: "Provider disconnected" } }])).toMatchObject({ shown: "Well, ", status: "cut_off" });
    expect(await app.hears("Hi", ["Well, ", { finish: "length" }])).toMatchObject({ shown: "Well, ", problem: { message: expect.stringContaining("too long") as string } });
  });

  test("calls nothing but OpenRouter", async () => {
    const app = await onOpenRouter();
    app.called.length = 0;
    await app.hears("Hi", ["Hello."], [judged("other")]);
    await seconds(10);
    const base = "https://openrouter.ai/api/v1";
    expect(new Set(app.called)).toEqual(new Set([`${base}/chat/completions`, `${base}/model/${SONNET}`, `${base}/key`]));
  });
});

describe("the cap", () => {
  const NEXT_MONTH = "2100-01-01T00:00:00.000Z";
  const capOf = (left: number, period: Cap["period"] = "monthly"): Cap => ({ limit: 10, left, period, resetsAt: period && NEXT_MONTH });

  test("and its use are looked up again when the Learner opens Models", async () => {
    const app = await onOpenRouter();
    app.state.cap = capOf(3, "weekly");
    await app.learner.action(api.openRouterKey.refresh);
    expect((await app.key()).cap).toEqual({ limit: 10, left: 3, period: "weekly", resetsAt: Date.parse(NEXT_MONTH) });
    app.state.cap = capOf(2, null);
    await app.learner.action(api.openRouterKey.refresh);
    expect((await app.key()).cap).toEqual({ limit: 10, left: 2 });
  });

  test("is known to be out of reach, or the key not to work any more", async () => {
    const app = await onOpenRouter();
    app.state.isDown = true;
    await expect(app.learner.action(api.openRouterKey.refresh)).rejects.toMatchObject(refusedWith("NOT_REACHED", "couldn't reach OpenRouter"));
    app.state.isDown = false;
    vi.stubEnv("OPENROUTER_API_KEY", "sk-or-v1-a-key-that-was-deleted");
    await expect(app.learner.action(api.openRouterKey.refresh)).rejects.toMatchObject(refusedWith("KEY_REFUSED", "may have been deleted"));
  });

  test("is mentioned in a Thread only once 10% is left", async () => {
    const app = await onOpenRouter();
    app.state.cap = capOf(1.01);
    await app.hears("Hi", ["Hello."], [judged("other")]);
    await seconds(10);
    expect((await app.notice()).cap).toBeUndefined();
    app.state.cap = capOf(1);
    await app.hears("Hi", ["Hello."], [judged("other")]);
    await seconds(10);
    expect((await app.notice()).cap).toMatchObject({ limit: 10, left: 1 });
    await app.pick("claude");
    expect((await app.notice()).cap).toBeUndefined();
  });

  test("isn't there for a key without one, which isn't looked up after a reply", async () => {
    const app = await onOpenRouter({ key: KEY_WITHOUT_CAP });
    app.called.length = 0;
    await app.hears("Hi", ["Hello."], [judged("other")]);
    await seconds(10);
    expect(app.called.filter((url) => url.endsWith("/key"))).toEqual([]);
    expect((await app.key()).cap).toBeUndefined();
    expect((await app.notice()).cap).toBeUndefined();
  });
});

describe("the notice", () => {
  test("is about the model for tutoring, and nobody who doesn't use Claude has to sign in to it", async () => {
    const app = await onOpenRouter();
    expect(await app.notice()).toEqual({ usesClaude: false, isOnClaude: false });
    await app.learner.action(api.modelSettings.chooseModel, { job: "reading", model: "claude-haiku-5-5" });
    expect(await app.notice()).toEqual({ usesClaude: true, isOnClaude: false });
    await app.pick("claude");
    await app.remove();
    expect(await app.notice()).toEqual({ usesClaude: true, isOnClaude: true });
    await app.save(GOOD_KEY);
    await app.pick("openrouter", app.project);
    expect(await app.learner.query(api.access.tutoring, { project: app.project })).toEqual({ usesClaude: false, isOnClaude: false });
  });
});

describe("a book", () => {
  const PAGE_READ = "A formula, $x^2 + y^2 = z^2$, and some words around it.";

  /** Two Projects with a book that has a formula on each page, so that they all have to be read. */
  async function withBooks() {
    const app = learnerWithBook();
    const pages = Array.from({ length: 12 }, (_, i) => [...prose(numberedWords(40, `p${i + 1}w`)), { text: "$x^2$ and $y^2$ make $z^2$", x: 72, y: 300 }]);
    const [first, second] = [await app.withBook(makePdf(pages, { outline })), await app.withBook(makePdf(pages, { outline }))];
    const found = finds([definition, ideal]);
    const textFor = (text: string, images: number) => {
      if (images > 0) return [PAGE_READ];
      if (!text.includes('<page n="')) return twoParts as string[];
      return (found as (request: ModelRequest) => string[])({ messages: [{ role: "learner", text }] } as ModelRequest);
    };
    const refused = { isOn: false, fromSecondPage: false, firstPage: false };
    let filtered: string | undefined;
    let pagesAsked = 0;
    const answer = ({ messages }: ModelRequest) => textFor(messages[0]!.text, messages[0]!.images?.length ?? 0);
    const outside = standIns((request): Answer => {
      if (refused.isOn) return { status: 402, error: { message: "Insufficient credits." } };
      const images = imagesIn(request).length;
      if (refused.firstPage && images > 0) {
        filtered ??= imagesIn(request)[0];
        if (filtered === imagesIn(request)[0]) return { status: 403, error: { message: "Input flagged", metadata: { reasons: ["violence"] } } };
      }
      if (refused.fromSecondPage && images > 0) {
        pagesAsked += 1;
        // The first is still being read when the key's credit runs out.
        return pagesAsked === 1 ? [5000, PAGE_READ] : { status: 402, error: { message: "Insufficient credits." } };
      }
      return textFor(partsOf(request).map(({ text }) => text ?? "").join("\n"), images);
    }, { answer });
    await app.learner.action(api.openRouterKey.save, { key: GOOD_KEY });
    await app.learner.action(api.modelSettings.chooseProvider, { provider: "openrouter", project: first.project });
    const reading = (source: Id<"sources">) => () => app.learner.query(api.pages.reading, { source });
    return { app, first, second, ...outside, refused, reading };
  }

  test("has its Concepts found and its pages read, each forbidding training", async () => {
    const { app, first, requests, reading } = await withBooks();
    await app.start(first.rings);
    await app.until(reading(first.source), ({ progress }) => progress === null && requests.some((one) => imagesIn(one).length > 0));
    const concepts = await app.until(() => app.concepts(first.project), (all) => all.length > 0);
    expect(concepts.map(({ name }) => name)).toEqual(expect.arrayContaining(["Rings", "Ideals"]));
    const pages = requests.filter((one) => imagesIn(one).length > 0);
    expect(new Set(pages.map(({ model }) => model))).toEqual(new Set([HAIKU]));
    expect(new Set(requests.filter((one) => !pages.includes(one)).map(({ model }) => model))).toEqual(new Set([SONNET]));
    for (const { provider } of requests) expect(provider).toEqual({ data_collection: "deny" });
  });

  test("whose pages wait for OpenRouter holds up none that Claude reads, and goes on with a new key", async () => {
    const { app, first, second, requests, refused, reading } = await withBooks();
    refused.isOn = true;
    await app.start(first.groups);
    await app.until(reading(first.source), ({ problem }) => problem !== undefined);
    await app.start(second.groups);
    await app.until(reading(second.source), ({ progress }) => progress === null);
    expect((await reading(first.source)()).problem!.message).toContain("no credit left");

    refused.isOn = false;
    requests.length = 0;
    await app.learner.action(api.openRouterKey.save, { key: KEY_WITHOUT_CAP });
    // Long before it would be tried again by itself.
    await app.until(reading(first.source), () => requests.length > 0);
    await app.until(reading(first.source), ({ progress }) => progress === null);
  });

  const HOUR = 60 * 60_000;
  const near = (resetsAt: number | null): Cap => ({ limit: 10, left: 0.9, period: resetsAt ? "daily" : null, resetsAt: resetsAt && new Date(resetsAt).toISOString() } as Cap);
  const findAll = async ({ app, first }: Awaited<ReturnType<typeof withBooks>>) => await app.learner.mutation(api.wholeBook.findConcepts, { source: first.source });
  const wholeBook = ({ app, first }: Awaited<ReturnType<typeof withBooks>>) => () => app.learner.query(api.wholeBook.get, { source: first.source });

  test("waits with 10% of the cap left, without a request, and goes on by itself after the reset", async () => {
    const all = await withBooks();
    const until = Date.now() + 2 * HOUR;
    all.state.cap = near(until);
    await seconds(61);
    await findAll(all);
    const { chapters } = await all.app.until(wholeBook(all), ({ chapters }) => chapters.progress?.problem !== undefined);
    expect(chapters.progress!.problem).toEqual({ message: "Only $0.90 of your OpenRouter key's $10 limit is left, and the app keeps that for tutoring.", until, ofKey: true });
    await seconds(60 * 60);
    expect(all.requests).toEqual([]);

    all.state.cap = { ...near(until + 24 * HOUR), left: 10 };
    await seconds(60 * 60 + 60);
    await all.app.until(wholeBook(all), ({ chapters }) => chapters.left === 0 && chapters.progress === null);
  });

  test("waits for a cap that never resets until it is raised, which opening Models finds out", async () => {
    const all = await withBooks();
    all.state.cap = near(null);
    await seconds(61);
    await findAll(all);
    const { chapters } = await all.app.until(wholeBook(all), ({ chapters }) => chapters.progress?.problem !== undefined);
    expect(chapters.progress!.problem!.message).toContain("It never resets");
    await seconds(24 * 60 * 60);
    expect(all.requests).toEqual([]);

    all.state.cap = { ...near(null), limit: 50, left: 40.9 };
    await all.app.learner.action(api.openRouterKey.refresh);
    await all.app.until(wholeBook(all), ({ chapters }) => chapters.left === 0 && chapters.progress === null);
  });

  test("has a Chapter's Concepts found with 10% left if the Learner starts it, while its pages wait", async () => {
    const all = await withBooks();
    all.state.cap = near(Date.now() + 200 * HOUR);
    await seconds(61);
    await findAll(all);
    await all.app.until(wholeBook(all), ({ chapters }) => chapters.progress?.problem !== undefined);
    await all.app.start(all.first.rings);
    await all.app.until(() => all.app.concepts(all.first.project), (found) => found.length > 0);
    await all.app.until(all.reading(all.first.source), ({ problem }) => problem !== undefined);
    expect(all.requests.filter((one) => imagesIn(one).length > 0)).toEqual([]);
  });

  test("gives up only the page that a content filter stops", async () => {
    const { app, first, reading, refused } = await withBooks();
    refused.firstPage = true;
    await app.start(first.groups);
    const { mayHaveErrors } = await app.until(reading(first.source), ({ progress, mayHaveErrors }) => progress === null && mayHaveErrors.length > 0);
    expect(mayHaveErrors).toHaveLength(1);
  });

  test("gives up no page for want of credit, though another was still read", async () => {
    const { app, first, refused, reading } = await withBooks();
    refused.fromSecondPage = true;
    await app.start(first.groups);
    await app.until(reading(first.source), ({ problem }) => problem !== undefined);
    // Time for many more tries than a page of its own gets.
    await seconds(6 * 60 * 60);
    refused.fromSecondPage = false;
    await app.learner.action(api.openRouterKey.save, { key: KEY_WITHOUT_CAP });
    await app.until(reading(first.source), ({ progress }) => progress === null);
    expect((await reading(first.source)()).mayHaveErrors).toEqual([]);
  });
});

test("none of it is for a caller who isn't signed in", async () => {
  const app = await onOpenRouter();
  await expect(app.t.query(api.openRouterKey.get)).rejects.toMatchObject({ data: { code: "NOT_SIGNED_IN" } });
  await expect(app.t.action(api.openRouterKey.save, { key: GOOD_KEY })).rejects.toMatchObject({ data: { code: "NOT_SIGNED_IN" } });
  await expect(app.t.action(api.openRouterKey.refresh)).rejects.toMatchObject({ data: { code: "NOT_SIGNED_IN" } });
  await expect(app.t.action(api.openRouterKey.remove, {})).rejects.toMatchObject({ data: { code: "NOT_SIGNED_IN" } });
});
