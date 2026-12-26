import { convexTest } from "convex-test";
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import sample from "../sample/judson.json";
import { asks, fakeFetch, judged } from "../tests/fakeModel";
import { api, internal } from "./_generated/api";
import type { ModelRequest } from "./model";
import schema from "./schema";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("the sample is a Project whose Chapters are ready to be taught", async () => {
  const requests: ModelRequest[] = [];
  const reply = [judged("other"), "What is a coset?", asks(1, "What is a left coset of H in G?")];
  vi.stubGlobal(
    "fetch",
    fakeFetch((request) => {
      requests.push(request);
      return reply;
    }),
  );
  const t = convexTest(schema);
  const learner = t.withIdentity({ subject: "learner" });
  const file = await t.run((ctx) => ctx.storage.store(new Blob(["%PDF"])));

  // As the command does, which can only hand over plain JSON.
  const data = sample as Omit<FunctionArgs<typeof internal.sample.load>, "file">;
  await t.mutation(internal.sample.load, { file, ...data });

  const [project] = await learner.query(api.projects.list, {});
  expect(await learner.query(api.concepts.list, { project: project!._id })).toHaveLength(23);
  const threads = await learner.query(api.threads.list, { project: project!._id });
  expect(threads.map(({ title }) => title)).toEqual([
    "6 Cosets and Lagrange's Theorem",
    "10 Normal Subgroups and Factor Groups",
    "11 Homomorphisms",
  ]);

  const thread = threads[0]!._id;
  await learner.mutation(api.messages.send, { thread, text: "Let's begin" });
  await vi.advanceTimersByTimeAsync(1000);
  expect(await learner.query(api.threads.get, { thread })).toMatchObject({ isAsking: true });
  // The contents list has the sections by their headings, and not the Chapter's own.
  expect(requests[0]!.messages[0]!.text).toContain("6 Cosets and Lagrange's Theorem (p. 74)\n  6.1 Cosets (p. 74)\n");
  // Taught from its own pages, under the numbers printed on them.
  expect(requests[0]!.messages[0]!.text).toMatch(/<page n="74">\n# Cosets and Lagrange's Theorem/);
});

test("nothing is added to a sample that was deleted while it was being loaded", async () => {
  const t = convexTest(schema);
  const learner = t.withIdentity({ subject: "learner" });
  const file = await t.run((ctx) => ctx.storage.store(new Blob(["%PDF"])));
  const data = sample as Omit<FunctionArgs<typeof internal.sample.load>, "file">;
  const source = await t.mutation(internal.sample.load, { file, ...data });
  const [project] = await learner.query(api.projects.list, {});
  await learner.mutation(api.projects.remove, { project: project!._id });
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  await t.mutation(internal.sample.savePositions, { source, pages: [{ n: 1, positions: [[]] }] });

  expect(await t.run((ctx) => ctx.db.query("positions").collect())).toEqual([]);
});
