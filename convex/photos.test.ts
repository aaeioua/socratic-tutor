import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { asks, finds, judged } from "../tests/fakeModel";
import type { Step } from "../tests/fakeModel";
import { learnerInThread, learnerWithQuestion, seconds } from "../tests/learnerInThread";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type App = Awaited<ReturnType<typeof learnerInThread>>;

/** What a JPEG begins with, and something to tell it from the others by. */
const photo = (name = "") => new Uint8Array([0xff, 0xd8, 0xff, ...new TextEncoder().encode(name)]).buffer;
/** The same as the model gets it, in Base64. */
const asSent = (name = "") => Buffer.from(photo(name)).toString("base64");
const written = (...texts: string[]) => [texts.map((text, i) => `<photo n="${i + 1}">\n${text}\n</photo>`).join("\n")];

function reads(app: App, photos: ArrayBuffer[], answer: Step[]) {
  app.willAnswer(answer);
  return app.learner.action(api.photos.read, { project: app.project, photos });
}

/** Has photos read that can be, and returns their IDs. */
async function added(app: App, ...names: string[]) {
  const answer = await reads(app, names.map(photo), written(...names));
  return answer.read!.map((one) => one!.photo);
}

const send = (app: App, text: string, photos: Id<"unsentPhotos">[]) =>
  app.learner.mutation(api.messages.send, { thread: app.thread, text, photos });

/** What is in each stored photo, in the order they were stored. */
const stored = (app: App) =>
  app.t.run(async ({ db, storage }) => {
    const files = await db.system.query("_storage").collect();
    const texts = await Promise.all(files.map(async ({ _id }) => await (await storage.get(_id))!.text()));
    // The one of the Source is a PDF.
    return texts.filter((text) => !text.startsWith("%PDF")).map((text) => text.replaceAll(/[^\w ]/g, ""));
  });

/** How many photos each of the Learner's messages shows. */
const shownWith = async (app: App) =>
  (await app.read()).filter(({ role }) => role === "learner").map(({ photos = [] }) => photos.length);

/** Which photos the last request has, by the message they are with, and the Learner's words in that. */
const withPhotos = (app: App) =>
  app.requests.at(-1)!.messages.flatMap(({ role, text, images }) =>
    images ? [[role, /<learner>\n(.*?)\n<\/learner>/s.exec(text)?.[1], images.map(({ base64 }) => base64)]] : [],
  );

const settle = (app: App) => app.t.finishAllScheduledFunctions(vi.runAllTimers);

test("one request reads all of the photos, and the tutor gets nothing", async () => {
  const app = await learnerInThread();

  const answer = await reads(app, [photo("a"), photo("b")], written("$x = 2$\n\nso $2x = 5$", "A triangle."));

  expect(answer).toMatchObject({ read: [{ text: "$x = 2$\nso $2x = 5$" }, { text: "A triangle." }] });
  expect(app.requests).toHaveLength(1);
  const [{ job, messages }] = app.requests as [(typeof app.requests)[0]];
  expect(job).toBe("photos");
  expect(messages.map(({ images }) => images)).toEqual([
    [asSent("a"), asSent("b")].map((base64) => ({ type: "image/jpeg", base64 })),
  ]);
  expect(await app.read()).toEqual([]);
});

test("the reader isn't given the question", async () => {
  const app = await learnerWithQuestion();
  await reads(app, [photo()], written("Yes."));
  expect(JSON.stringify(app.requests.at(-1))).not.toContain("normal");
});

test("a gap stays in the text, and can be sent", async () => {
  const app = await learnerWithQuestion();
  const answer = await reads(app, [photo()], written("$x = [?]$"));
  expect(answer).toMatchObject({ read: [{ text: "$x = [?]$" }] });

  await app.says("$x = [?]$", [judged("other"), "What is it?"]);
  expect((await app.read()).at(-2)!.shown).toBe("$x = [?]$");
});

test("a formula that was put on lines of its own becomes one line", async () => {
  const app = await learnerInThread();
  const answer = await reads(app, [photo()], written("So\n$$\nx = 2\n$$\nand done."));
  expect(answer).toMatchObject({ read: [{ text: "So\n$x = 2$\nand done." }] });
});

test("a photo in which nothing can be read is told apart from the others, and isn't kept", async () => {
  const app = await learnerInThread();
  const answer = await reads(app, [photo("a"), photo("b"), photo("c")], written("", "$x = 2$", "[?]\n$[?]$"));
  expect(answer).toMatchObject({ read: [null, { text: "$x = 2$" }, null] });
  expect(await stored(app)).toEqual(["b"]);
});

test("a request that fails says why and until when, keeps nothing, and can be made again", async () => {
  const app = await learnerInThread();
  const usedUp = { message: "Your Claude allowance is used up.", until: Date.now() + 60_000 };

  expect(await reads(app, [photo("a")], [usedUp])).toEqual({ problem: usedUp });
  expect(await reads(app, [photo("a")], [{ breakOff: true }])).toHaveProperty("problem.message");
  // Not in the form it was asked for, such as a refusal.
  expect(await reads(app, [photo("a"), photo("b")], ["I can't help with that."])).toHaveProperty("problem.message");
  expect(await reads(app, [photo("a"), photo("b")], written("Only one."))).toHaveProperty("problem.message");
  expect(await stored(app)).toEqual([]);

  expect(await reads(app, [photo("a")], written("$x = 2$"))).toMatchObject({ read: [{ text: "$x = 2$" }] });
});

test("only a few photos are read, and nothing else, and only for the Learner", async () => {
  const app = await learnerInThread();
  const read = (photos: ArrayBuffer[]) => app.learner.action(api.photos.read, { project: app.project, photos });
  const page = new TextEncoder().encode("<script>").buffer;

  await expect(read([photo(), photo(), photo(), photo()])).rejects.toMatchObject({ data: { code: "TOO_MANY_PHOTOS" } });
  await expect(read([photo(), page])).rejects.toMatchObject({ data: { code: "NOT_A_PHOTO" } });
  await expect(read([new Uint8Array([0xff, 0xd8, 0xff, ...new Uint8Array(4_000_000)]).buffer])).rejects.toMatchObject({
    data: { code: "NOT_A_PHOTO" },
  });
  await expect(app.t.action(api.photos.read, { project: app.project, photos: [photo()] })).rejects.toMatchObject({ data: { code: "NOT_SIGNED_IN" } });
  expect(app.requests).toEqual([]);
});

test("the checked text is judged like a typed answer, and the log holds only that", async () => {
  const app = await learnerWithQuestion();
  const photos = await added(app, "a", "b");
  app.willAnswer([judged("right"), "Right."]);
  await send(app, "Yes, it is.", photos);
  await app.replyEnds();

  expect(await app.log()).toMatchObject([{ answer: "Yes, it is.", outcome: "pass" }]);
  expect(await shownWith(app)).toEqual([0, 2]);
  expect(await stored(app)).toEqual(["a", "b"]);
});

test("a Thread can begin with a photo", async () => {
  const app = await learnerInThread();
  const photos = await added(app, "a");
  app.willAnswer([judged("other"), "Hello."]);
  app.thread = await app.learner.mutation(api.threads.start, { project: app.project, text: "$x = 2$", photos });
  await app.replyEnds();
  expect(await shownWith(app)).toEqual([1]);
});

test("a photo is sent once, by the one who added it, and with no more than two others", async () => {
  const app = await learnerInThread();
  const [first, ...others] = [...(await added(app, "a", "b")), ...(await added(app, "c", "d"))];
  await expect(send(app, "Hi", [first!, ...others])).rejects.toMatchObject({ data: { code: "TOO_MANY_PHOTOS" } });
  await app.t.run((ctx) => ctx.db.patch(others[0]!, { owner: "other" }));
  await expect(send(app, "Hi", [first!, others[0]!])).rejects.toMatchObject({ data: { code: "PHOTO_GONE" } });
  await expect(send(app, "Hi", [first!, first!])).rejects.toMatchObject({ data: { code: "PHOTO_GONE" } });
  expect(await app.read()).toEqual([]);

  app.willAnswer([judged("other"), "Hello."]);
  await send(app, "Hi", [first!]);
  await app.replyEnds();
  await expect(send(app, "Hi", [first!])).rejects.toMatchObject({ data: { code: "PHOTO_GONE" } });
});

test("a message keeps its photos when it is edited, and when it waits and is sent again", async () => {
  const app = await learnerWithQuestion();
  const photos = await added(app, "a");
  app.willAnswer([judged("other"), "Go on."]);
  await send(app, "Yse.", photos);
  await app.replyEnds();

  app.willAnswer([{ message: "Claude is busy." }]);
  const last = async () => (await app.read()).findLast(({ role }) => role === "learner")!;
  await app.learner.mutation(api.messages.edit, { message: (await last())._id, text: "Yes." });
  await app.replyEnds();
  expect(await last()).toMatchObject({ shown: "Yes.", status: "waiting", photos: [expect.any(String)] });

  app.willAnswer([judged("other"), "Go on."]);
  await app.learner.mutation(api.messages.sendAgain, { message: (await last())._id, text: "Yes!" });
  await app.replyEnds();
  expect(await last()).toMatchObject({ shown: "Yes!", status: "complete", photos: [expect.any(String)] });
  await settle(app);
  expect(await stored(app)).toEqual(["a"]);
});

test.each(["Thread", "Project"])("photos go with their %s", async (kind) => {
  const app = await learnerInThread();
  const photos = await added(app, "a", "b");
  app.willAnswer([judged("other"), "Hello."]);
  await send(app, "Hi", photos);
  await app.replyEnds();

  if (kind === "Thread") await app.learner.mutation(api.threads.remove, { thread: app.thread });
  else await app.learner.mutation(api.projects.remove, { project: app.project });
  await settle(app);

  expect(await stored(app)).toEqual([]);
});

test("a photo that is taken out goes at once, but only for the one who added it", async () => {
  const app = await learnerInThread();
  const [first, second] = await added(app, "a", "b");
  const theirs = app.t.withIdentity({ subject: "other" }).mutation(api.photos.remove, { photo: first! });
  await expect(theirs).rejects.toMatchObject({ data: { code: "PHOTO_GONE" } });

  await app.learner.mutation(api.photos.remove, { photo: first! });
  await app.learner.mutation(api.photos.remove, { photo: first! });

  expect(await stored(app)).toEqual(["b"]);
  await app.learner.mutation(api.photos.remove, { photo: second! });
  expect(await stored(app)).toEqual([]);
});

test("a photo that is never sent goes after a day, also if a Backup was restored meanwhile", async () => {
  const app = await learnerInThread();
  const hours = (n: number) => seconds(n * 60 * 60);
  await added(app, "a");
  await hours(23);
  expect(await stored(app)).toEqual(["a"]);
  await hours(2);
  expect(await stored(app)).toEqual([]);

  await added(app, "b");
  await app.t.action(internal.carryOn.halt);
  await hours(20);
  await app.t.mutation(internal.carryOn.start);
  await hours(3);
  expect(await stored(app)).toEqual(["b"]);
  await hours(2);
  expect(await stored(app)).toEqual([]);
});

test("the tutor gets the photos with the message they belong to, in the same place from then on", async () => {
  const app = await learnerWithQuestion();
  const [first, second, third] = await added(app, "a", "b", "c");
  app.willAnswer([finds({ search: ["cosets"] })], [judged("wrong"), "Not so.", asks(1, "How many cosets?")]);
  await send(app, "No, as drawn.", [first!, second!]);
  await app.replyEnds();
  expect(withPhotos(app)).toEqual([["learner", "No, as drawn.", [asSent("a"), asSent("b")]]]);
  const { messages: before } = app.requests.at(-1)!;

  app.willAnswer([judged("other"), "Go on."]);
  await send(app, "Two.", [third!]);
  await app.replyEnds();

  expect(withPhotos(app)).toEqual([
    ["learner", "No, as drawn.", [asSent("a"), asSent("b")]],
    ["learner", "Two.", [asSent("c")]],
  ]);
  expect(app.requests.at(-1)!.messages.slice(0, before.length)).toEqual(before);
});

test("the tutor gets them again when the message is edited, and once", async () => {
  const app = await learnerWithQuestion();
  const photos = await added(app, "a");
  app.willAnswer([judged("other"), "Go on."], [judged("other"), "Go on."]);
  await send(app, "Yse.", photos);
  await app.replyEnds();
  const { _id: message } = (await app.read()).at(-2)!;
  await app.learner.mutation(api.messages.edit, { message, text: "Yes." });
  await app.replyEnds();
  expect(withPhotos(app)).toEqual([["learner", "Yes.", [asSent("a")]]]);
});

test("a message is judged apart by its text alone", async () => {
  const app = await learnerWithQuestion();
  const photos = await added(app, "a");
  app.willAnswer(["Right."], [judged("right")]);
  await send(app, "Yes.", photos);
  await app.replyEnds();
  expect(app.requests.at(-1)!.job).toBe("judging");
  expect(withPhotos(app)).toEqual([]);
});
