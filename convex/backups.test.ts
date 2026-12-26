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
