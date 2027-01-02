import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { asks, judged } from "../tests/fakeModel";
import { seconds } from "../tests/learnerInThread";
import { SEER } from "../tests/fakeOllama";
import type { Answer } from "../tests/fakeOllama";
import { ADDRESS, BESIDE, onOllama } from "../tests/onOllama";
import { api } from "./_generated/api";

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

test("the Learner enters Ollama's address, and is tutored by a model that is installed there", async () => {
  const app = await onOllama({ tutor: null });
  expect(await app.learner.query(api.ollamaAddress.get)).toEqual({ isBeside: false, context: 32_768 });

  await app.save(ADDRESS);

  expect(await app.learner.query(api.ollamaAddress.get)).toEqual({ address: ADDRESS, isBeside: false, context: 32_768 });
  // Only what can answer, and only what runs on the computer itself.
  expect((await app.offered()).map(({ model, levels, readsImages }) => [model, levels, readsImages])).toEqual([
    ["seer:4b", ["none", "high"], true],
    ["thinker:20b", ["low", "medium", "high"], false],
    ["small:1b", [], false],
    ["tiny:1b", [], false],
  ]);
  await app.choose("tutoring", "seer:4b");
  const reply = await app.hears("Hi", [{ thinks: "Hm." }, judged("other"), "Let's begin. Is N normal?", asks(1, "Is N normal?", "Yes.")]);

  expect(reply).toMatchObject({ role: "tutor", status: "complete", shown: "Let's begin. Is N normal?" });
  expect(app.requests).toHaveLength(1);
  expect(app.requests[0]).toMatchObject({ model: "seer:4b", truncate: false, shift: false, options: { num_ctx: 32_768 } });
  expect(await app.isAsking()).toBe(true);
});

test.each([
  ["nobody:11434", /can't reach Ollama at nobody:11434\. Start it.*OLLAMA_HOST.*no password/],
  ["http://localhost:11434", /localhost is the app itself.*host\.docker\.internal:11434/],
  ["elsewhere:80", /isn't Ollama/],
  ["ftp://host.docker.internal", /isn't an address/],
  ["http://me:secret@host.docker.internal:11434", /isn't an address/],
  ["", /isn't an address/],
])("the address %s is checked when it is saved, and refused with what to do", async (address, why) => {
  const app = await onOllama();
  await expect(app.save(address)).rejects.toMatchObject({ data: { message: expect.stringMatching(why) as string } });
  // The one before stays.
  expect(await app.learner.query(api.ollamaAddress.get)).toMatchObject({ address: ADDRESS });
});

test("an Ollama that would cut a long prompt without a word is refused", async () => {
  const app = await onOllama({ tutor: null });
  app.state.version = "0.12.5";
  await expect(app.save()).rejects.toMatchObject({ data: { message: expect.stringContaining("0.12.6") as string } });
  app.state.version = "0.13.0-rc1";
  await app.save();
});

test("the effort is the job's own where the model has that level, and is sent as the model takes it", async () => {
  const app = await onOllama({ tutor: "thinker:20b" });
  expect((await app.inUse()).tutoring).toMatchObject({ effort: "low" });
  await app.hears("Hi");
  await app.choose("tutoring", "seer:4b");
  await app.hears("Hi again");
  await app.learner.mutation(api.modelSettings.chooseEffort, { job: "tutoring", effort: "none" });
  await app.hears("And again");
  expect(app.requests.map(({ think }) => think)).toEqual(["low", undefined, false]);
});

test("a new version of a model's file is a new judge", async () => {
  const app = await onOllama();
  await app.hears("Hi", [judged("other"), "Well?", asks(1, "Is N normal?", "Yes.")]);
  await app.hears("Yes.", [judged("right"), "Right.", asks(1, "And why?", "So.")]);
  app.state.models = app.state.models.map((one) => ({ ...one, digest: one.digest.replace("d8b0", "ffff") }));
  await app.hears("Because.", [judged("right"), "Right again."]);
  const judges = (await app.log()).map(({ model }) => model);
  expect(judges).toEqual(["seer:4b@d8b0f5e9760c", "seer:4b@fffff5e9760c"]);
});

test("a stop ends the request", async () => {
  const app = await onOllama();
  app.answers.push([judged("other"), "Let us", 60_000, " begin."]);
  await app.send("Hi");
  await seconds(1);
  await app.stop();
  await seconds(1);
  expect(app.signals[0]?.aborted).toBe(true);
  expect((await app.read()).at(-1)).toMatchObject({ shown: "Let us", status: "stopped" });
});

/** The reason that the Learner sees on a message that got no reply. */
const whyOf = (message: { status: string; problem?: { message: string } }) => [message.status, message.problem?.message];

test("with Ollama gone the message is kept with what to do, and it can be sent again once Ollama is back", async () => {
  const app = await onOllama();
  app.state.isDown = true;
  const [status, why] = whyOf(await app.hears("Hi"));
  expect(status).toBe("waiting");
  expect(why).toMatch(/can't reach Ollama at host\.docker\.internal:11434\. Start it.*OLLAMA_HOST/);

  app.state.isDown = false;
  app.answers.push([judged("other"), "Hello."]);
  await app.sendAgain();
  expect((await app.read()).map(({ shown }) => shown)).toEqual(["Hi", "Hello."]);
});

test("an Ollama that stops in the middle of a reply is asked again, and then the reason is there", async () => {
  const app = await onOllama();
  app.answers.push([judged("other"), "Let us", 1000, { breakOff: true }]);
  await app.send("Hi");
  await seconds(0.5);
  app.state.isDown = true;
  await app.replyEnds();
  expect((await app.read()).at(-1)).toMatchObject({ shown: "Let us", status: "cut_off", problem: { message: expect.stringContaining("can't reach Ollama") as string } });
});

test.each([
  ["removed", [], "Ollama doesn't have seer:4b any more. Install it again, or choose another model in Settings, under Models."],
  [
    "put in place by one of the cloud",
    [{ ...SEER, remote: { remote_model: "seer", remote_host: "https://ollama.com:443" } }],
    "seer:4b doesn't run on your computer, but on a server of Ollama's, so nothing was sent. Choose another model in Settings, under Models.",
  ],
])("a model that was %s isn't asked, and the message is kept", async (_, models, why) => {
  const app = await onOllama();
  app.state.models = models;
  expect(whyOf(await app.hears("Hi"))).toEqual(["waiting", why]);
  expect(app.requests).toEqual([]);
});

test("a prompt that doesn't fit is refused with the size needed, and goes through once the Learner raises the context", async () => {
  const app = await onOllama();
  await app.setContext(8192);
  await app.lengthenPages(20_000);
  const [status, why] = whyOf(await app.hears("Hi"));
  expect(status).toBe("waiting");
  expect(why).toMatch(/^This needs 1\d,\d{3} tokens, and more for the answer\. The context has 8,192\. Raise the context for Ollama in Settings, under Models\.$/);

  await app.setContext(32_768);
  app.answers.push([judged("other"), "It is."]);
  await app.sendAgain();
  expect((await app.read()).at(-1)).toMatchObject({ shown: "It is.", status: "complete" });
});

test("the size is there too for a model that Ollama gives none for", async () => {
  const app = await onOllama({ tutor: "thinker:20b" });
  await app.setContext(8192);
  await app.lengthenPages(20_000);
  const [status, why] = whyOf(await app.hears("Hi"));
  expect(status).toBe("waiting");
  expect(why).toMatch(/^This needs about \d\d,000 tokens, and more for the answer\. The context has 8,192\. Raise the context/);
});

test("a model gets no more context than it takes, and then the Learner is told to choose another", async () => {
  const app = await onOllama({ tutor: "small:1b" });
  await app.lengthenPages(20_000);
  expect(whyOf(await app.hears("Hi"))[1]).toMatch(/The context has 8,192\. This model takes no more, so choose another one/);
});

test.each([
  [[{ finish: "length" }], "The answer didn't fit into the context of 32,768 tokens any more. Raise the context for Ollama in Settings, under Models."],
  [[{ error: "the model runner has stopped" }], "Ollama couldn't answer this. It says: “the model runner has stopped”"],
  [{ status: 500, error: "model requires more system memory (9.1 GiB) than is available (3.2 GiB)" }, "Ollama couldn't answer this. It says: “model requires more system memory (9.1 GiB) than is available (3.2 GiB)” A smaller model or context needs less."],
  [{ status: 503, error: "server busy, please try again.  maximum pending requests exceeded" }, "Ollama is busy with other requests."],
] as [Answer, string][])("what keeps Ollama from answering is said in plain words: %j", async (answer, why) => {
  const app = await onOllama();
  expect(whyOf(await app.hears("Hi", answer))).toEqual(["waiting", why]);
});

test("once the address is removed, the app says on every page what to do", async () => {
  const app = await onOllama();
  const notice = () => app.learner.query(api.access.tutoring, {});
  expect(await notice()).toMatchObject({ isOnClaude: false });
  expect((await notice()).problem).toBeUndefined();
  await app.learner.mutation(api.ollamaAddress.remove, {});
  expect((await notice()).problem).toMatchObject({ message: expect.stringMatching(/no Ollama any more.*Settings.*address of another/) as string });
  expect(whyOf(await app.hears("Hi"))).toEqual(["waiting", (await notice()).problem!.message]);
});

test("only a model that reads images is taken for pages and photos, and the Learner can do without one", async () => {
  const app = await onOllama({ tutor: "thinker:20b" });
  await expect(app.choose("reading", "thinker:20b")).rejects.toMatchObject({ data: { message: "This model can't read images, so it can't read pages." } });
  await app.choose("reading", "seer:4b");
  expect((await app.inUse()).reading).toMatchObject({ provider: "ollama", model: "seer:4b", effort: "high" });
  const photo = new Uint8Array([0xff, 0xd8, 0xff, 1]).buffer;
  const read = () => app.learner.action(api.photos.read, { project: app.project, photos: [photo] });
  app.answers.push(["<photo>x</photo>"]);
  await read();
  expect(app.requests.at(-1)).toMatchObject({ model: "seer:4b", messages: [{ role: "system" }, { images: [expect.any(String)] }] });

  await app.readNoPages();
  expect((await app.inUse()).reading).toBeNull();
  expect(await read()).toMatchObject({ problem: { message: "None of the models that you chose can read images, so photos can't be read." } });
  await expect(app.learner.mutation(api.pages.readAgain, { source: app.source, n: 138, stronger: false })).rejects.toMatchObject({ data: { code: "NO_READER" } });
});

/** What server/start.ts sets, which Compose tells whether Ollama runs beside the app. */
const runBeside = (isOn: boolean) => vi.stubEnv("OLLAMA_BESIDE", isOn ? BESIDE : "");

test("an Ollama beside the app is found without an address", async () => {
  runBeside(true);
  const app = await onOllama({ tutor: null });
  expect(await app.learner.query(api.ollamaAddress.get)).toEqual({ isBeside: true, context: 32_768 });
  expect((await app.offered()).map(({ model }) => model)).toEqual(["seer:4b"]);

  await app.choose("tutoring", "seer:4b");
  expect((await app.learner.query(api.access.tutoring, {})).problem).toBeUndefined();
  expect(await app.hears("Hi", [judged("other"), "Hello."])).toMatchObject({ status: "complete", shown: "Hello." });
});

test("an address that the Learner entered goes before the Ollama beside the app, until it is removed", async () => {
  runBeside(true);
  const app = await onOllama({ tutor: null });
  await app.save();
  expect(await app.learner.query(api.ollamaAddress.get)).toMatchObject({ address: ADDRESS, isBeside: true });
  expect((await app.offered()).map(({ model }) => model)).toContain("thinker:20b");

  await app.learner.mutation(api.ollamaAddress.remove, {});
  expect((await app.offered()).map(({ model }) => model)).toEqual(["seer:4b"]);
});

test("once Ollama doesn't run beside the app any more, the app says so on every page, and the message is kept until it is back", async () => {
  runBeside(true);
  const app = await onOllama({ tutor: null });
  await app.choose("tutoring", "seer:4b");

  runBeside(false);
  const why = "The app has no Ollama any more. In Settings, under Models, you can see how to run one beside the app, or enter the address of another.";
  expect((await app.learner.query(api.access.tutoring, {})).problem).toMatchObject({ message: why });
  expect(whyOf(await app.hears("Hi"))).toEqual(["waiting", why]);

  runBeside(true);
  app.answers.push([judged("other"), "Hello."]);
  await app.sendAgain();
  expect((await app.read()).map(({ shown }) => shown)).toEqual(["Hi", "Hello."]);
});

test("an Ollama beside the app that doesn't answer isn't to be opened to the network", async () => {
  runBeside(true);
  const app = await onOllama({ tutor: null });
  await app.choose("tutoring", "seer:4b");
  app.beside.isDown = true;
  const [status, why] = whyOf(await app.hears("Hi"));
  expect(status).toBe("waiting");
  expect(why).toMatch(/^The app can't reach the Ollama that runs beside it\./);
  expect(why).not.toContain("OLLAMA_HOST");
});
