import { convexTest } from "convex-test";
import { beforeEach, expect, test, vi } from "vitest";
import { internal } from "./_generated/api";
import type { Conversion } from "./conversions";
import schema from "./schema";

const conversions = vi.hoisted((): Conversion[] => []);
vi.mock(import("./conversions"), () => ({ CONVERSIONS: conversions, DATA_VERSION: 1 }));

const owner = "learner";

beforeEach(() => {
  conversions.length = 0;
});

/** An install from before these conversions, with some Projects and settings. */
async function installWith(projects: number) {
  const t = convexTest(schema);
  await t.run(async ({ db }) => {
    for (let i = 0; i < projects; i++) await db.insert("projects", { owner, name: `${i}` });
    await db.insert("settings", { owner, timeZone: "Europe/Oslo" });
  });
  return {
    step: () => t.mutation(internal.convert.step),
    run: () => t.action(internal.convert.run),
    names: async () => (await t.run(({ db }) => db.query("projects").collect())).map(({ name }) => name),
    zone: async () => (await t.run(({ db }) => db.query("settings").first()))?.timeZone,
    version: () => t.run(async ({ db }) => (await db.query("version").collect()).map(({ data, conversion }) => ({ data, conversion }))),
  };
}

/** Adds a mark to every Project's name, which shows if one is converted twice. */
const mark = (sign: string): Conversion => ({
  projects: async (db, { _id, name }) => await db.patch(_id, { name: (name as string) + sign }),
});

test("without a conversion, the data only gets its version", async () => {
  const install = await installWith(2);

  await install.run();
  await install.run();

  expect(await install.version()).toEqual([{ data: 1 }]);
  expect(await install.names()).toEqual(["0", "1"]);
});

test("data goes through every later conversion, in order, and each record once", async () => {
  conversions.push(mark("a"), {
    ...mark("b"),
    settings: async (db, { _id }) => await db.patch(_id, { timeZone: "UTC" }),
  });
  const install = await installWith(3);

  await install.run();

  expect(await install.names()).toEqual(["0ab", "1ab", "2ab"]);
  expect(await install.zone()).toBe("UTC");
  expect(await install.version()).toEqual([{ data: 3 }]);

  conversions.push(mark("c"));
  await install.run();
  expect(await install.names()).toEqual(["0abc", "1abc", "2abc"]);
  expect(await install.version()).toEqual([{ data: 4 }]);
});

test("a conversion that is stopped carries on where it was", async () => {
  conversions.push(mark("a"));
  const install = await installWith(1200);

  expect(await install.step()).toBe(false);
  const half = await install.names();
  expect(half.filter((name) => name.endsWith("a"))).toHaveLength(500);
  expect(await install.version()).toMatchObject([{ data: 1, conversion: { to: 2, table: "projects" } }]);

  await install.run();
  expect((await install.names()).toSorted()).toEqual(Array.from({ length: 1200 }, (_, i) => `${i}a`).toSorted());
  expect(await install.version()).toEqual([{ data: 2 }]);
});

test("a conversion that breaks changes nothing in that batch, and says so", async () => {
  conversions.push({
    projects: async (db, { _id, name }) => {
      if (name === "2") throw new Error("This one doesn't fit.");
      await db.patch(_id, { name: "changed" });
    },
  });
  const install = await installWith(3);

  await expect(install.run()).rejects.toThrow("This one doesn't fit.");

  expect(await install.names()).toEqual(["0", "1", "2"]);
  expect(await install.version()).toEqual([]);
});
