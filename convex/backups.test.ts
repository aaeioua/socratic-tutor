import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

test("the Learner sees when a Backup failed, until one is made", async () => {
  const t = convexTest(schema);
  const learner = t.withIdentity({ subject: "learner" });
  const report = (failedAt: number | null) => t.mutation(internal.backups.setFailedAt, { failedAt });
  const shown = () => learner.query(api.backups.failedAt);

  expect(await shown()).toBeNull();
  await report(null);
  expect(await shown()).toBeNull();
  await report(1000);
  await report(2000);
  expect(await shown()).toBe(2000);
  expect(await t.withIdentity({ subject: "other" }).query(api.backups.failedAt)).toBeNull();
  await report(null);
  expect(await shown()).toBeNull();
});

test("only someone who is signed in can ask", async () => {
  await expect(convexTest(schema).query(api.backups.failedAt)).rejects.toThrow("NOT_SIGNED_IN");
});

test("every stored file is listed, a page at a time", async () => {
  const t = convexTest(schema);
  const ids = await t.run(async (ctx) => {
    const all = [];
    for (let i = 0; i < 450; i++) all.push(await ctx.storage.store(new Blob([`%PDF ${i}`])));
    return all;
  });

  const listed = [];
  let cursor: string | null = null;
  for (let isDone = false; !isDone; ) {
    const found: { files: { _id: string; url: string }[]; cursor: string; isDone: boolean } = await t.query(
      internal.backups.files,
      { cursor },
    );
    listed.push(...found.files);
    ({ cursor, isDone } = found);
  }

  expect(listed.map(({ _id }) => _id).toSorted()).toEqual(ids.toSorted());
  expect(listed.every(({ url }) => URL.canParse(url))).toBe(true);
});
