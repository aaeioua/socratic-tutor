import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

// Time stands still, so the Sources are never read. sources.test.ts does that.
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function owners() {
  const t = convexTest(schema);
  const as = (subject: string) => {
    const owner = t.withIdentity({ subject });
    return {
      async create(fileName: string) {
        const file = await t.run((ctx) => ctx.storage.store(new Blob(["%PDF-"])));
        return await owner.mutation(api.projects.create, { file, fileName });
      },
      async names() {
        return (await owner.query(api.projects.list, {})).map(({ name }) => name);
      },
    };
  };
  return { learner: as("learner"), other: as("other"), t };
}

test("the newest Project comes first", async () => {
  const { learner } = owners();

  await learner.create("Algebra.pdf");
  await learner.create("Topology.pdf");

  expect(await learner.names()).toEqual(["Topology", "Algebra"]);
});

test("another owner's Projects never appear", async () => {
  const { learner, other } = owners();

  await learner.create("Algebra.pdf");
  await other.create("Topology.pdf");

  expect(await learner.names()).toEqual(["Algebra"]);
  expect(await other.names()).toEqual(["Topology"]);
});

test.each([
  ["Abstract Algebra.pdf", "Abstract Algebra"],
  ["  notes__on_groups .PDF", "notes on groups"],
  ["Vol. 2.pdf.pdf", "Vol. 2.pdf"],
  ["no extension", "no extension"],
  [".pdf", "Untitled"],
  [`${"a".repeat(300)}.pdf`, "a".repeat(200)],
])("a Project made from %j is named %j", async (fileName, name) => {
  const { learner } = owners();

  await learner.create(fileName);

  expect(await learner.names()).toEqual([name]);
});

test("a file that never arrived starts no Project", async () => {
  const { t, learner } = owners();
  const file = await t.run(async (ctx) => {
    const id = await ctx.storage.store(new Blob(["%PDF-"]));
    await ctx.storage.delete(id);
    return id;
  });

  const create = t
    .withIdentity({ subject: "learner" })
    .mutation(api.projects.create, { file, fileName: "Algebra.pdf" });

  await expect(create).rejects.toMatchObject({ data: { code: "NO_FILE" } });
  expect(await learner.names()).toEqual([]);
});
