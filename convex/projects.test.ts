import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const signedIn = () => convexTest(schema).withIdentity({ subject: "learner" });

async function names(owner: ReturnType<typeof signedIn>) {
  const projects = await owner.query(api.projects.list, {});
  return projects.map((project) => project.name);
}

test("a created Project is in the list", async () => {
  const learner = signedIn();

  const id = await learner.mutation(api.projects.create, { name: "Algebra" });

  expect(await learner.query(api.projects.list, {})).toEqual([{ _id: id, name: "Algebra" }]);
});

test("the newest Project comes first", async () => {
  const learner = signedIn();

  await learner.mutation(api.projects.create, { name: "Algebra" });
  await learner.mutation(api.projects.create, { name: "Topology" });

  expect(await names(learner)).toEqual(["Topology", "Algebra"]);
});

test("another owner's Projects never appear", async () => {
  const t = convexTest(schema);
  const learner = t.withIdentity({ subject: "learner" });
  const other = t.withIdentity({ subject: "other" });

  await learner.mutation(api.projects.create, { name: "Algebra" });
  await other.mutation(api.projects.create, { name: "Topology" });

  expect(await names(learner)).toEqual(["Algebra"]);
  expect(await names(other)).toEqual(["Topology"]);
});

test("a Project without a name is refused and nothing is added", async () => {
  const learner = signedIn();

  await expect(learner.mutation(api.projects.create, { name: "  " })).rejects.toMatchObject({
    data: { code: "NAME_MISSING", message: "Give the Project a name." },
  });

  expect(await names(learner)).toEqual([]);
});

test("a name over 200 characters is refused, not counting the spaces around it", async () => {
  const learner = signedIn();
  const longest = "a".repeat(200);

  await expect(
    learner.mutation(api.projects.create, { name: `${longest}a` }),
  ).rejects.toMatchObject({
    data: { code: "NAME_TOO_LONG", message: "Use a name of 200 characters or fewer." },
  });
  await learner.mutation(api.projects.create, { name: ` ${longest} ` });

  expect(await names(learner)).toEqual([longest]);
});
